// Cloudflare Pages Function: POST /api/donate
// Creates a Stripe Checkout session for a one-off or monthly donation
// and redirects the donor to Stripe's hosted payment page.
//
// Required secret (Cloudflare dashboard → your Pages project → Settings →
// Variables and Secrets):  STRIPE_SECRET_KEY = sk_live_... (or sk_test_...)
//
// Currency and min/max come from src/data/donate.json (edited in Sveltia →
// Settings → Donation form) and are bundled in at build time, so the form
// and this check always agree.
import settings from "../../src/data/donate.json";

const CURRENCY = String(settings.currency || "EUR").toLowerCase(); // single currency: EUR
const MIN_AMOUNT = Number(settings.minAmount) || 5; // €
const MAX_AMOUNT = Number(settings.maxAmount) || 100000; // €
const DONATE_PATH = "/donate-now/"; // page the form lives on
const THANKS_PATH = "/donate-now/thanks/";

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  const fail = (code) => Response.redirect(`${origin}${DONATE_PATH}?error=${code}#donate`, 303);

  if (!env.STRIPE_SECRET_KEY) {
    console.error("STRIPE_SECRET_KEY is not set");
    return fail("config");
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail("amount");
  }

  const monthly = form.get("frequency") === "monthly";

  // A typed "other amount" wins over the preset buttons.
  const custom = String(form.get("custom_amount") ?? "").trim().replace(",", ".");
  const preset = form.get(monthly ? "amount_monthly" : "amount_once"); // a number or "custom"
  const euros = Number(custom || preset);

  if (!Number.isFinite(euros) || euros < MIN_AMOUNT || euros > MAX_AMOUNT) {
    return fail("amount");
  }
  const cents = Math.round(euros * 100); // Stripe wants the smallest currency unit

  const p = new URLSearchParams();
  p.set("mode", monthly ? "subscription" : "payment");
  p.set("locale", "auto");
  p.set("line_items[0][quantity]", "1");
  p.set("line_items[0][price_data][currency]", CURRENCY);
  p.set("line_items[0][price_data][unit_amount]", String(cents));
  // Name the line item after the chosen card ("Feed one child") so it shows
  // on Stripe's checkout page and receipt.
  const options = (monthly ? settings.monthlyOptions : settings.oneOffOptions) ?? [];
  const option = custom ? null : options.find((o) => Number(o.amount) === euros);
  const what = option?.label ? `${option.label} – ` : "";
  p.set(
    "line_items[0][price_data][product_data][name]",
    `${what}${monthly ? "Monthly donation" : "Donation"} – Beth Myriam`
  );
  if (monthly) {
    p.set("line_items[0][price_data][recurring][interval]", "month");
    p.set("subscription_data[metadata][source]", "website");
  } else {
    p.set("submit_type", "donate"); // button says "Donate" instead of "Pay"
    p.set("customer_creation", "always"); // keeps one-off donors in your Stripe customer list
    p.set("payment_intent_data[metadata][source]", "website");
  }
  p.set("metadata[frequency]", monthly ? "monthly" : "once");
  p.set("success_url", `${origin}${THANKS_PATH}?session_id={CHECKOUT_SESSION_ID}${monthly ? "&monthly=1" : ""}`);
  p.set("cancel_url", `${origin}${DONATE_PATH}#donate`);
  // No payment_method_types: Stripe shows whatever you enable in the
  // dashboard (cards, PayPal, Apple Pay, ...) when it supports the mode.

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: p,
  });
  const data = await res.json();

  if (!res.ok || !data.url) {
    console.error("Stripe error:", data?.error?.message ?? res.status);
    return fail("stripe");
  }
  return Response.redirect(data.url, 303);
}

// Anything other than POST just goes back to the form.
export function onRequestGet({ request }) {
  return Response.redirect(new URL(DONATE_PATH, request.url).toString(), 303);
}

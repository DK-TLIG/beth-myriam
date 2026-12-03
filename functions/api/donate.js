// Cloudflare Pages Function: POST /api/donate
// Creates a Stripe Checkout session for a one-off or monthly donation
// and redirects the donor to Stripe's hosted payment page.
//
// Required secret (Cloudflare dashboard → your Pages project → Settings →
// Variables and Secrets):  STRIPE_SECRET_KEY = sk_live_... (or sk_test_...)
//
// Amounts, min/max and the currency list come from src/data/donate.json
// (Sveltia → Settings → Donation form), all in euros. A donor may pick another
// currency: presets are converted at the day's rate and rounded
// (src/lib/currency.js), and Stripe charges exactly that amount in that
// currency. If the rate feed is down, only EUR is accepted.
import settings from "../../src/data/donate.json";
import { getRates, allowedCurrencies } from "../_lib/rates.js";
import { convert, toMinorUnits } from "../../src/lib/currency.js";
import { langOf, optionLabel, path, ui } from "../_lib/lang.js";

const MIN_AMOUNT = Number(settings.minAmount) || 5; // €
const MAX_AMOUNT = Number(settings.maxAmount) || 100000; // €
const SLACK = 0.1; // tolerance on converted min/max (rates move during the day)
const DONATE_PATH = "/donate-now/"; // page the form lives on (/fr/donate-now/ etc.)
const THANKS_PATH = "/donate-now/thanks/";

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  let lang = "en";
  const fail = (code) => Response.redirect(`${origin}${path(DONATE_PATH, lang)}?error=${code}#donate`, 303);

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail("amount");
  }
  lang = langOf(form.get("lang"));

  if (!env.STRIPE_SECRET_KEY) {
    console.error("STRIPE_SECRET_KEY is not set");
    return fail("config");
  }

  const monthly = form.get("frequency") === "monthly";

  const code = String(form.get("currency") || "EUR").toUpperCase();
  if (!allowedCurrencies().includes(code)) return fail("amount");
  let rate = 1;
  if (code !== "EUR") {
    rate = (await getRates())?.rates?.[code];
    if (!rate) return fail("currency"); // rate feed down: the form switches to EUR
  }

  // A typed "other amount" wins over the preset buttons. For presets the form
  // sends the converted amount it showed (local_amount); without JavaScript
  // it is EUR and the preset value itself.
  const num = (v) => Number(String(v ?? "").trim().replace(",", "."));
  const custom = String(form.get("custom_amount") ?? "").trim();
  const preset = form.get(monthly ? "amount_monthly" : "amount_once"); // EUR amount or "custom"
  const amount = custom
    ? num(custom)
    : code === "EUR"
      ? num(preset)
      : num(form.get("local_amount")) || convert(num(preset), code, { [code]: rate });

  const slack = code === "EUR" ? 0 : SLACK;
  if (!Number.isFinite(amount) || amount < MIN_AMOUNT * rate * (1 - slack) || amount > MAX_AMOUNT * rate * (1 + slack)) {
    return fail("amount");
  }
  const units = toMinorUnits(amount, code); // Stripe wants the smallest currency unit

  const p = new URLSearchParams();
  p.set("mode", monthly ? "subscription" : "payment");
  p.set("locale", lang === "en" ? "auto" : lang); // Stripe checkout in the page language
  p.set("line_items[0][quantity]", "1");
  p.set("line_items[0][price_data][currency]", code.toLowerCase());
  p.set("line_items[0][price_data][unit_amount]", String(units));
  // Name the line item after the chosen card ("Feed one child") so it shows
  // on Stripe's checkout page and receipt.
  const options = (monthly ? settings.monthlyOptions : settings.oneOffOptions) ?? [];
  const index = custom ? -1 : options.findIndex((o) => Number(o.amount) === num(preset));
  const label = index >= 0 ? optionLabel(monthly ? "monthlyOptions" : "oneOffOptions", index, lang) : "";
  const what = label ? `${label} – ` : "";
  p.set(
    "line_items[0][price_data][product_data][name]",
    `${what}${ui(monthly ? "donate.stripeMonthly" : "donate.stripeOnce", lang)} – Beth Myriam`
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
  p.set("metadata[language]", lang);
  if (code !== "EUR") p.set("metadata[approx_eur]", (amount / rate).toFixed(2));
  p.set("success_url", `${origin}${path(THANKS_PATH, lang)}?session_id={CHECKOUT_SESSION_ID}${monthly ? "&monthly=1" : ""}`);
  p.set("cancel_url", `${origin}${path(DONATE_PATH, lang)}#donate`);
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

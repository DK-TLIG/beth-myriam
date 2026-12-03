// POST /api/cancel — cancel a monthly donation without logging in.
//
// The donor gives the email address they donated with and the last 4 digits
// of the card (or IBAN) that pays it. Every active Stripe subscription whose
// customer has that email and whose payment method ends in those digits is
// cancelled immediately: no further charges. Works for subscriptions made on
// this site and for old GiveWP ones (same Stripe account).
//
// Env: STRIPE_SECRET_KEY, TURNSTILE_SECRET_KEY. Optional: CONTACT_TO (+ Brevo
// vars) to tell staff about each cancellation.
import { back, readForm, field, isEmail, turnstileOk, sendMail } from "../_lib/forms.js";
import { stripe } from "../_lib/stripe.js";
import { langOf, path } from "../_lib/lang.js";

const PAGE = "/donate-now/cancel/";
const LIVE = new Set(["active", "trialing", "past_due", "unpaid", "incomplete"]);

/** Last 4 digits of a PaymentMethod or legacy Source/Card, if it has any. */
function last4(pm) {
  if (!pm || typeof pm !== "object") return null;
  return pm.last4 ?? pm.card?.last4 ?? pm.sepa_debit?.last4 ?? pm[pm.type]?.last4 ?? null;
}

export async function onRequestPost({ request, env }) {
  const form = await readForm(request);
  if (!form) return back(request, null, "error", PAGE);
  const lang = langOf(form.get("lang"));
  const page = path(PAGE, lang);
  if (field(form, "website")) return back(request, form, "notfound", page); // honeypot

  const email = field(form, "email", 254);
  const digits = field(form, "last4", 10).replace(/\D/g, "");
  if (!isEmail(email) || digits.length !== 4) return back(request, form, "invalid", page);
  if (!(await turnstileOk(form, request, env))) return back(request, form, "captcha", page);
  if (!env.STRIPE_SECRET_KEY) {
    console.error("STRIPE_SECRET_KEY is not set");
    return back(request, form, "error", page);
  }

  try {
    // Stripe's email filter is case-sensitive: try as typed and lower-cased.
    const customers = new Map();
    for (const e of new Set([email, email.toLowerCase()])) {
      const q = new URLSearchParams({ email: e, limit: "100" });
      q.append("expand[]", "data.invoice_settings.default_payment_method");
      q.append("expand[]", "data.default_source");
      const list = await stripe(env, `customers?${q}`);
      for (const c of list.data) customers.set(c.id, c);
    }

    const toCancel = [];
    for (const c of customers.values()) {
      const q = new URLSearchParams({ customer: c.id, status: "all", limit: "100" });
      q.append("expand[]", "data.default_payment_method");
      q.append("expand[]", "data.default_source");
      const subs = await stripe(env, `subscriptions?${q}`);
      for (const s of subs.data) {
        if (!LIVE.has(s.status)) continue;
        // The card that pays: set on the subscription, else the customer's default.
        const pm = s.default_payment_method ?? s.default_source ?? c.invoice_settings?.default_payment_method ?? c.default_source;
        if (last4(pm) === digits) toCancel.push(s);
      }
    }

    if (!toCancel.length) return back(request, form, "notfound", page);

    for (const s of toCancel) await stripe(env, `subscriptions/${s.id}`, undefined, "DELETE");
    console.log(`cancel: ${toCancel.length} subscription(s) cancelled`);

    if (env.CONTACT_TO) {
      // Best effort; the cancellation itself has already happened.
      await sendMail(env, {
        to: env.CONTACT_TO,
        subject: "Beth Myriam: monthly donation cancelled on the website",
        rows: [
          ["Email", email],
          ["Language", lang],
          ["Subscriptions", toCancel.map((s) => s.id).join(", ")],
          ["Note", "Cancelled by the donor via /donate-now/cancel/. No action needed."],
        ],
      }).catch(() => {});
    }
    return back(request, form, "cancelled", page);
  } catch (e) {
    console.error("cancel: Stripe error:", e.message);
    return back(request, form, "error", page);
  }
}

export function onRequestGet({ request }) {
  return Response.redirect(new URL(PAGE, request.url).href, 303);
}

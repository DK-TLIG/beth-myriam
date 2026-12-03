// Cloudflare Pages Function: GET /api/manage?session_id=cs_...
// Opens Stripe's customer portal (change amount/card, cancel) for the donor
// of a finished Checkout session — no login email needed.
//
// The Checkout session id is only ever handed to the donor's browser (in the
// thank-you page address), so it works as a private link. The thank-you page
// tells monthly donors to bookmark it.
//
// Needs: STRIPE_SECRET_KEY, and the customer portal activated in Stripe
// (Settings → Billing → Customer portal).

import { stripe } from "../_lib/stripe.js";
import { langOf, path } from "../_lib/lang.js";

const DONATE_PATH = "/donate-now/";
// Contact page shows "write to us and we'll change or cancel it for you".
const FALLBACK_PATH = "/contact/?form=contact-form&status=manage#contact-form";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const lang = langOf(url.searchParams.get("lang"));
  const fail = () => Response.redirect(`${url.origin}${path(FALLBACK_PATH, lang)}`, 303);
  const id = url.searchParams.get("session_id") ?? "";

  if (!env.STRIPE_SECRET_KEY || !/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return fail();

  try {
    const session = await stripe(env, `checkout/sessions/${id}`);
    if (session.status !== "complete" || !session.customer) return fail();

    const p = new URLSearchParams();
    p.set("customer", session.customer);
    p.set("return_url", `${url.origin}${path(DONATE_PATH, lang)}`);
    if (lang !== "en") p.set("locale", lang);
    const portal = await stripe(env, "billing_portal/sessions", p);
    return Response.redirect(portal.url, 303);
  } catch (e) {
    console.error("Stripe portal error:", e.message);
    return fail();
  }
}

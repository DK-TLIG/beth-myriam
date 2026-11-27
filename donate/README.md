# Donations for Astro on Cloudflare Pages (Stripe, one-off + monthly)

No server. A single Cloudflare Pages Function creates a Stripe Checkout
session; Stripe hosts the payment page, sends receipts and runs the
monthly subscriptions.

## Files

| File | Goes to |
|---|---|
| `functions/api/donate.js` | `functions/api/donate.js` at the **project root** (next to `src/`, not inside it) |
| `src/components/DonateForm.astro` | your components folder |
| `src/data/donate.json` | `src/data/donate.json` (edited by Sveltia) |
| `src/pages/donate.astro` | example page; swap in your own layout |
| `src/pages/donate/thanks.astro` | thank-you page Stripe redirects to |
| `public/admin/config-donate-snippet.yml` | paste into your existing Sveltia `config.yml` under `collections:` |

> **Static vs. SSR:** the `functions/` folder works when Astro builds a
> static site (the default). If you use the `@astrojs/cloudflare` adapter
> in server/hybrid mode, Pages ignores `functions/`; move the code to
> `src/pages/api/donate.ts` with `export const prerender = false` and an
> `export const POST` handler instead.

If your donation page isn't at `/donate`, change `DONATE_PATH` and
`THANKS_PATH` at the top of `donate.js`.

## Stripe setup (one time)

1. **API key:** Stripe → Developers → API keys. Copy the secret key.
2. **Add it to Cloudflare:** Pages project → Settings → Variables and Secrets →
   add `STRIPE_SECRET_KEY` as an *encrypted* secret (Production; use a
   `sk_test_` key for Preview). Redeploy.
3. **Payment methods:** Stripe → Settings → Payment methods. Turn on
   MobilePay, Apple Pay / Google Pay. Stripe only shows a method where it
   supports the mode, so MobilePay may appear for one-off gifts only.
4. **Receipts:** Stripe → Settings → Customer emails → turn on emails for
   successful payments (and for subscriptions/renewals).
5. **Let donors cancel:** Stripe → Settings → Billing → Customer portal →
   activate it, allow cancelling and updating payment method, then copy the
   **login link** into "Stripe customer portal link" in Sveltia. It shows
   up under the form.
6. **Branding:** Stripe → Settings → Branding (logo, colours) so the
   checkout page looks like your site.

## Test locally

```sh
echo 'STRIPE_SECRET_KEY=sk_test_...' > .dev.vars   # don't commit this
npm run build
npx wrangler pages dev dist
```

Open http://localhost:8788/donate and pay with card `4242 4242 4242 4242`,
any future date and any CVC. Check the payment / subscription in the Stripe
dashboard (test mode).

## Adjusting

- Min/max amount and currency: constants at the top of `donate.js`
  (also update the `min`/`max` on the "Other amount" input).
- Texts and preset amounts: Sveltia → Settings → Donation form.
- Button colour: `--accent` in the component's `<style>`.

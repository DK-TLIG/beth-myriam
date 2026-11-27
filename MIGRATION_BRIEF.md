# Brief: port bethmyriam.org from WordPress to Astro + Sveltia CMS on Cloudflare Pages

## Goal
Rebuild bethmyriam.org as a static Astro site, hosted on Cloudflare Pages and
edited through Sveltia CMS. It should look and read the same as the current
site, and editors should manage all content in Sveltia without touching code.
Donations move from GiveWP to Stripe Checkout through a Pages Function
(already written; see `donate/`).

## Current site (WordPress on WP Engine)
- English only.
- Plugins: Slider Revolution 6.8, nd-shortcodes (theme add-on), GiveWP.
- Menu: Home, Mission, Locations, Volunteer, About, Contact, Blog, DONATE.
- Home page: a hero with a "Help Us" call to action, impact stats (5 continents
  / 20 countries / 33 Beth Myriams / 1,500,000 meals yearly), volunteer
  profiles, an embedded Vimeo video, a newsletter signup, and social links.
- The donate page is `/donate-now/`. Home links to it from "Donate Now",
  "feed one child" and "feed three children".

## Source material in this repo (I will provide these)
- `source/export.xml`: WordPress export (Tools → Export → All content).
- `source/uploads/`: a copy of `wp-content/uploads`.
- `source/mirror/`: a downloaded copy of the live site
  (`wget --mirror --convert-links --adjust-extension --page-requisites --no-parent https://bethmyriam.org`).

Use `export.xml` for content and `mirror/` as the visual reference. Slider
Revolution and nd-shortcodes content shows up as shortcodes in the export, so
rebuild those sections as Astro components, matching the rendered HTML in
`mirror/`. Don't try to emulate the shortcodes.

## Tasks
1. **Scaffold.** Set up a new Astro project with static output and no SSR
   adapter, so the `functions/` folder works on Pages. Put shared layout,
   header, footer and navigation in components.
2. **Content.** Convert posts and pages into Astro content collections
   (Markdown plus frontmatter: title, date, slug, excerpt, featured image).
   Clean up WordPress HTML into Markdown and drop the shortcodes. Put images
   in `src/assets/` or `public/uploads/`, keeping the original filenames, and
   rewrite all image URLs.
3. **Editable home page.** Store the hero, impact stats, volunteer profiles,
   the Vimeo URL and the social links in data files (JSON or YAML), and make
   each one editable in Sveltia.
4. **Sveltia CMS.** Set up `public/admin/index.html` and `config.yml` with
   collections for blog posts and pages, plus a "Settings" files collection
   for the home page, navigation, footer, and the donation form (snippet
   provided). Turn on media uploads.
5. **Donations.** Integrate the provided files:
   - `functions/api/donate.js`: goes at the project root.
   - `src/components/DonateForm.astro`, `src/data/donate.json`,
     `src/pages/donate/thanks.astro`.
   - Serve the form at `/donate-now/` to match the old URL, and update
     `DONATE_PATH` / `THANKS_PATH` in `donate.js` to match.
   - **Currency:** the function is hardcoded to DKK. Ask me which currency
     (or currencies) to use before finalising. If there is more than one, add
     a currency selector, make the function validate it against an allowlist,
     and give each currency its own preset amounts.
   - Point the "feed one child" / "feed three children" buttons at the form
     with a preset amount (for example `/donate-now/?amount=…`), and make the
     form read that parameter.
6. **Newsletter.** Find which email service the current form posts to (look
   at the form `action` in `mirror/`) and replace it with that service's
   embed or API, including the consent checkbox. Ask me if it isn't clear.
7. **Volunteer and contact forms.** Build each one as a Pages Function that
   emails the submission, using an email API that works from Cloudflare
   (ask me which one), with Cloudflare Turnstile for spam protection.
8. **Redirects.** Keep the old paths where you can. Create `public/_redirects`
   for changed paths, and a `functions/_middleware.js` that handles
   WordPress query-string URLs (`/?page_id=441`, `/?p=123`). Build the ID →
   new path map from `export.xml`. Also cover `/feed/`, category and tag
   URLs, and `/wp-content/uploads/...` → the new image paths.
9. **SEO.** Carry over titles and meta descriptions, and add a sitemap
   (`@astrojs/sitemap`), canonical URLs and Open Graph tags.

## Constraints
- No server, no database. Only static files and Cloudflare Pages Functions.
- Secrets (`STRIPE_SECRET_KEY`, the email API key, the Turnstile secret) live
  in Cloudflare environment variables, with `.dev.vars` used locally. Never
  commit them.
- Keep dependencies minimal and the site fast (optimised images, little
  client-side JavaScript).
- Make sure it builds and passes `npx wrangler pages dev dist` before you
  report it as done.

## Don't touch (I'll handle these)
- The live WordPress site, GiveWP, and the Stripe or PayPal accounts. Existing
  monthly donors must keep being charged. Use the **same Stripe account** for
  the new form, so old and new subscriptions sit in one place and the Stripe
  customer portal works for all of them.
- DNS. I'll switch the domain once the new site is approved on a
  `*.pages.dev` preview.

## Done when
- Every page and post in the export exists on the new site, and every old
  URL either resolves or redirects. Generate a checklist from `export.xml`
  and check every item off.
- Editors can change every visible text, image and donation amount in
  Sveltia.
- Both a one-off and a monthly test donation succeed in Stripe test mode.
- Newsletter, volunteer and contact submissions arrive.

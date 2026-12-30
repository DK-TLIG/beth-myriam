# bethmyriam.org

Static [Astro](https://astro.build) site on Cloudflare Pages, edited with
[Sveltia CMS](https://github.com/sveltia/sveltia-cms) at `/admin/`. Replaces the
WordPress site on WP Engine. Donations go through Stripe Checkout; newsletter,
contact and volunteer forms go through Brevo; spam protection is Cloudflare Turnstile.

No server and no database: only static files plus a few Pages Functions in `functions/`.

The site is in **English, French, Spanish and German** (see [Languages](#languages)).

## Layout

```
src/
  content/
    posts/        blog posts          (Sveltia: Blog posts)
    locations/    Beth Myriam centres (Sveltia: Locations)
    pages/        plain pages         (Sveltia: Pages)
    main/         mission, about, volunteer, contact, donate-now, locations, blog
                  — each file has its own fields
    */fr/ es/ de/ translations of the files above, same file names
  data/           home.json, navigation.json, footer.json, site.json,
                  donate.json, bank.json, newsletter.json, ui.json  (Sveltia: Settings)
                  fr/ es/ de/  translations of those files
                  image-sizes.json (generated before every build, don't edit)
                  wp-map.json (old WordPress ids → new pages, for redirects)
  i18n/           languages, links per language, interface texts (index.ts)
  lib/content.ts  loads an entry in a language, falling back to English
  pages/[...lang]/  every page, once per language: /mission/, /fr/mission/, ...;
                  [slug].astro serves posts, pages and locations at /<slug>/
  components/     header (with language switcher), footer, slider, forms, ...
functions/
  api/donate.js       Stripe Checkout (one-off + monthly, EUR)
  api/contact.js      contact form → email via Brevo
  api/volunteer.js    volunteer form → email via Brevo
  api/newsletter.js   newsletter signup → Brevo contact list
  _middleware.js      old WordPress URLs: /?page_id=…, /?p=…, /wp-content/uploads/…
  _lib/lang.js        languages for the functions (return to /fr/…, Stripe in French, …)
public/
  uploads/        all images (the WordPress media library, optimised) + CMS uploads
  admin/          Sveltia CMS (index.html, config.yml)
  _redirects      old WordPress paths → new paths
  _routes.json    Functions only run on /, /index.php, /api/*, /wp-content/*
scripts/
  check-bank.mjs  stops the build on a wrong or unknown IBAN (see Bank accounts)
  image-sizes.mjs records image sizes before every build
  check-urls.mjs  checks every old URL and every page (all languages) on a running site
  optimize-dist-images.mjs, responsive-images.mjs  image steps after every build (see Sveltia)
source/           old WordPress backup, local only — NEVER commit (secrets + donor data)
```

## Setup after cloning

Needs Node.js 22 or newer, which includes npm (version in `.nvmrc`).

```sh
# Fedora
sudo dnf install nodejs22-bin nodejs22-npm-bin     # gives plain `node` and `npm` commands
# Debian/Ubuntu: see https://nodejs.org/en/download (the distro package is often too old)
# macOS:        brew install node@22
node -v                              # should print v22 or newer

git clone <repo-url> bethmyriam && cd bethmyriam
npm ci                               # installs exactly what package-lock.json lists
cp .dev.vars.example .dev.vars       # only needed for `npm run preview`
```

### Windows

Everything runs natively on Windows 10/11; WSL is not needed. Use
**PowerShell** (Windows Terminal → PowerShell).

1. Install Node.js and Git (or download the installers from nodejs.org and
   git-scm.com; the defaults are fine):

   ```powershell
   winget install OpenJS.NodeJS.LTS     # any version 22 or newer works
   winget install Git.Git
   ```

   Then **close and reopen PowerShell**, so it finds the new `node`, `npm`
   and `git` commands, and check: `node -v` should print v22 or newer.

2. Allow npm to run. PowerShell blocks scripts by default, which shows up as
   *"npm.ps1 cannot be loaded because running scripts is disabled on this
   system"*. Allow them for your own account once:

   ```powershell
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   ```

3. Clone and install. Run the lines one at a time; Windows PowerShell 5 doesn't
   understand `&&`:

   ```powershell
   git clone <repo-url> bethmyriam
   cd bethmyriam
   npm ci
   Copy-Item .dev.vars.example .dev.vars    # only needed for `npm run preview`
   ```

The commands under [Develop](#develop) work as written in PowerShell (`cp` is
a PowerShell alias for `Copy-Item`; in the old Command Prompt use `copy`).
Stop `npm run dev` or `npm run preview` with Ctrl+C. Git may convert line
endings to CRLF in your copy; that is fine, the repository keeps LF.


## Develop

```sh
npm run dev                         # http://localhost:4321 (no Functions)

cp .dev.vars.example .dev.vars      # fill in test keys; never commit .dev.vars
npm run preview                     # build + wrangler pages dev on :8788 (with Functions)
node scripts/check-urls.mjs         # with preview running: every old URL resolves
```

## Cloudflare Pages

- Framework preset: Astro. Build command `npm run build`, output directory `dist`.
- Node version: Cloudflare reads `.nvmrc` (22). Setting `NODE_VERSION=22` also works.
- Variables and Secrets (encrypt the secret ones; use test keys for Preview):

| Name | What |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe secret key — **the same Stripe account GiveWP uses** (`sk_test_…` for Preview) |
| `BREVO_API_KEY` | Brevo → Settings → SMTP & API → API keys |
| `BREVO_LIST_ID` | ID of the newsletter list in Brevo → Contacts → Lists |
| `BREVO_DOI_TEMPLATE_ID` | optional: double opt-in template; confirmation lands on `/newsletter-welcome/` |
| `MAIL_FROM` | sender address, verified in Brevo (Senders & IP) |
| `MAIL_FROM_NAME` | optional sender name |
| `CONTACT_TO` | where contact-form emails go (comma-separated) |
| `VOLUNTEER_TO` | where volunteer-form emails go (defaults to `CONTACT_TO`) |
| `TURNSTILE_SECRET_KEY` | Turnstile widget secret |
| `HEARTBEAT_TOKEN` | optional, secret: token the mail-heartbeat monitor sends in `X-Heartbeat-Token` |
| `HEARTBEAT_TO` | optional: where heartbeat test mails go (the monitor's address) |

**Mail heartbeat.** With both `HEARTBEAT_*` variables set, a `POST /api/contact`
with the right `X-Heartbeat-Token` header sends a test mail to `HEARTBEAT_TO`
through the same Brevo path as a real message and answers JSON `{"ok":true}`
(502 if Brevo refuses, 403 for a wrong token). An outside monitor runs this
twice a day and alerts when the mail stops arriving. If either variable is
missing, the heartbeat is off and the header is ignored. The monitor itself (a
Cloudflare Worker in another account) is in `ops/mail-heartbeat/`.

The Turnstile **site key** is public; editors set it in Sveltia → Settings → Site
(the repo ships Cloudflare's always-pass test key). Add both the `*.pages.dev`
host and `bethmyriam.org` to the widget's hostnames. (`www.bethmyriam.org` is
redirected to `bethmyriam.org` by a Cloudflare Redirect Rule; keep its proxied
DNS record.)

## Donations (Stripe)

`functions/api/donate.js` creates a Checkout session (EUR, or the donor's currency: see below). Amounts, min/max
and texts come from `src/data/donate.json` (Sveltia → Settings → Donation form),
so the form and the server check always agree. Links such as
`/donate-now/?amount=18&frequency=monthly` pre-select an amount (used by the
“Feed one child / three children” cards on the home page).

### Currencies

Editors enter all amounts in euros. Donors can give in 27 currencies (the
old GiveWP list minus Croatian kuna and Russian ruble). The list is under
Sveltia → Settings → Donation form → "Currencies donors can choose".

- The form picks a currency from the browser language (da-DK → DKK, en-GB →
  GBP, eurozone or unknown → EUR). Donors can change it, and the choice is
  remembered in the browser.
- Amounts are converted at the day's rate and rounded to nice numbers
  (`src/lib/currency.js`: €18 → 135 kr, £15). Stripe charges exactly that
  amount in that currency, and Stripe converts the payout to EUR, with a fee.
  Each Stripe payment has `metadata.approx_eur`.
- Rates come from open.er-api.com via `functions/api/rates.js`
  (`functions/_lib/rates.js`), cached for 12 hours.
- If the rate site doesn't respond, the form shows EUR only and the server
  accepts EUR only.
- A live rate more than 25% away from `src/data/fx-reference.json` is ignored,
  and that currency isn't offered. The band is wider for ARS, LBP and TRY.
  Refresh the reference about once a year:
  `curl -s https://open.er-api.com/v6/latest/EUR`, then copy the 27 rates in.
  Live rates are never replaced by the reference.

One-time Stripe setup: see `donate/README.md` (payment methods, receipts,
customer portal, branding). Put the customer-portal login link in Sveltia →
Settings → Donation form so monthly donors — including existing GiveWP
subscribers, who are in the same Stripe account — can manage their giving.

Cancelling must be as easy as signing up, with no login (Danish requirement):

- `/donate-now/cancel/` (linked in every footer and under the donate form):
  email + last 4 digits of the card/IBAN → `functions/api/cancel.js` cancels
  the matching Stripe subscriptions immediately (also old GiveWP ones) and
  tells `CONTACT_TO`. PayPal subscriptions (old GiveWP ones) have no last 4
  digits: those donors are pointed to the contact form.
- Thank-you page after a monthly gift: button to the donor's Stripe customer
  portal via `functions/api/manage.js` (no email). Needs the customer portal
  activated in Stripe.

Test: card `4242 4242 4242 4242`, any future date, any CVC, once as one-off and
once as monthly; check both in the Stripe dashboard (test mode).

## Bank accounts

The accounts on `/donate-now/` are in `src/data/bank.json` (Sveltia → Settings →
Bank accounts), shared by all languages. Two checks guard against forgery:

- **Build:** `scripts/check-bank.mjs` stops the build if an IBAN in `bank.json`
  is mistyped, or if any page (a blog post, say) shows an IBAN that isn't in it.
  The published site then stays as it was; the reason is in the build log.
- **Live site:** a Worker outside this Cloudflare account checks the published
  bank details every 15 minutes against an approved signature and raises an
  alarm on any change. See `ops/mail-heartbeat/README.md`.

To change an account, or any text in the bank section:

1. Confirm a new account by phone with the foundation, on a number you already
   know. Never rely on an email alone.
2. Change it in Sveltia.
3. The webmaster reads the published page and approves the new signature in the
   Worker. Until then the alarm stays on.

Test: `npm run test:bank`.

## Editors (Sveltia CMS)

Editors sign in at `/admin/` with a username and password. They don't need a
GitHub account. Sign-in, users and roles come from
[Sveltia CMS Additions](https://sveltiacms.app/docs/additions), a Cloudflare
Worker at `sveltia-cms-additions.webteam-70e.workers.dev`
(`auth_type: additions` in `public/admin/config.yml`). It needs Sveltia CMS
0.271.0 or later; the version is pinned in `public/admin/index.html`
(5.28.0 since December 2026). Before upgrading, read the release notes and
open `/admin/` on a preview: Sveltia checks the config on load and lists any
errors on the sign-in screen.

The Worker has its own repository, `DK-TLIG/sveltia-cms-additions`; update it
there. Signing in with Google or Cloudflare Access (a tlig.org group) is wanted
but not supported by Additions yet: it is on their list of planned features.

- First run: `/admin/` → "Use Admin Secret" (`ADMIN_SECRET` is in the Worker's
  settings; keep it in a password manager). The wizard creates the first admin
  and a GitHub App. Install the app on this repository only.
- Add people under `/admin/` → Administration. Give editors the *editor* role.
  Allowed domains: `bethmyriam.org`, the `*.pages.dev` host, and
  `localhost` for local testing.
- Keep two-factor login on for the Cloudflare and GitHub accounts. Protect
  `main` with a ruleset that blocks force pushes and deletion, and don't put
  the app on the bypass list.

Every save is a commit; Pages rebuilds in about a minute. Uploaded images are
resized to max 2000 px and converted to WebP in the browser before upload
(HEIC phone photos included, camera/GPS metadata removed); SVGs are minified.
Images that bypass the CMS (e.g. committed straight to GitHub) are caught at
build time: `scripts/optimize-dist-images.mjs` runs after every `npm run build`
and shrinks anything over 2000 px or 500 KB in the published copy only, listing
each change in the build log. Then `scripts/responsive-images.mjs` gives every
page image AVIF and WebP copies in several widths (`/_img/`, cached for a year)
and wraps it in `<picture>`, so phones download small files and old browsers
still get the original. Keep the Cloudflare build command `npm run build` so
these steps run, and turn on build caching in Pages (Settings → Builds): the
copies are kept in `node_modules/.astro/` and a build without them takes about
a minute longer.

The home-page video shows a cover image (Settings → Home page → Video cover
image) with a play button; the Vimeo player and its ~200 KB of scripts load
only when someone presses play.

## Languages

English is the default and keeps the old URLs (`/mission/`). French, Spanish
and German live under `/fr/`, `/es/` and `/de/` with the same slugs
(`/fr/mission/`). The header has a language switcher; each page tells search
engines about its other-language versions (`hreflang`, also in the sitemap).

- **The home page follows the visitor's language.** `functions/_middleware.js`
  sends a first visit to `/` to `/fr/`, `/es/` or `/de/` when the browser
  prefers that language (Accept-Language); others stay on English. A language
  picked in the header switcher is remembered (cookie `bm_lang`, one year) and
  wins over the browser. Only `/` redirects: links to any other page open
  exactly as written, and search engines (no language header) get English.
- **Translations sit next to the English files**, in `fr/`, `es/` and `de/`
  subfolders (`src/content/locations/fr/tokyo-in-japan.md`,
  `src/data/de/home.json`). That is the Sveltia CMS i18n layout
  "multiple_folders" with the default language left out of the path.
- **In Sveltia** every entry has a language switcher at the top right. Texts
  are translated per language; images, amounts, links and dates are shared and
  edited in English only. New entries start in English; other languages are
  added from the ⋮ menu.
- **A page that has no translation yet** shows the English text with a short
  notice, and tells search engines the English page is the original. So adding
  an English-only post never breaks a link.
- **Buttons, form labels and messages** are in `src/data/ui.json` (Sveltia →
  Settings → Interface texts). Texts may contain `{placeholders}` and simple
  `**bold**` / `[link](/path/)`; links are pointed at the right language
  automatically, so write them without `/fr/`.
- **Forms and donations follow the page language**: the functions send
  visitors back to `/fr/…`, Stripe Checkout and its receipt are in French, and
  staff emails say which language the visitor used. Staff emails themselves
  stay in English.
- **Publishing a language** is a switch in `src/data/languages.json`
  (Sveltia → Settings → Published languages); English is always on. A
  switched-off language is not built: no `/de/…` pages, not in the language
  switcher, the sitemap or `hreflang`, the home page never redirects to it
  and the forms treat it as English. Its translation files stay in place and
  stay editable in Sveltia, so switching it back on is all it takes. With
  only English on, the language switcher is hidden.
- **Adding a language**: add it to `ALL_LOCALES` (+ names) in
  `src/i18n/index.ts`, the lists in `functions/_lib/lang.js` and
  `astro.config.mjs`, a switch in `src/data/languages.json` and in the
  Published languages entry, and `i18n.locales` in `public/admin/config.yml`;
  then translate `ui.json`.


## Old WordPress links

The site was moved from WordPress in December 2026; the importer has been
removed. Old addresses keep working through `public/_redirects` (paths),
`functions/_middleware.js` with `src/data/wp-map.json` (`/?page_id=…`, `/?p=…`,
`/wp-content/uploads/…`). `node scripts/check-urls.mjs` checks them against a
running site. Edit `_redirects` by hand if a page is renamed.

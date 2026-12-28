# Mail heartbeat

Checks twice a day that the contact form's mail really arrives. It runs as a Cloudflare Worker named `mail-heartbeat` in the Cloudflare account that holds jsaops.net. That is **not** the account that hosts this site's Pages project, so it is deployed separately and Pages never builds this folder.

1. **Cron** (06:00 and 18:00 UTC): `POST https://bethmyriam.org/api/contact` with the header `X-Heartbeat-Token`. The site sends a test mail through its normal Brevo path to `heartbeat+bethmyriam@jsaops.net` and answers `{"ok":true}`.
   - Any other answer is sent at once as an error event to the GlitchTip project `beth-myriam`.
   - A 303 redirect means the site's `HEARTBEAT_*` variables are not set.
2. **Email Routing** passes `heartbeat@jsaops.net` to the Worker; subaddressing is on. The Worker reads the first `Authentication-Results` header, which comes from `mx.cloudflare.net`.
   - If it shows `dmarc=pass` for the site's domain, the Worker pings the GlitchTip heartbeat monitor ("bethmyriam contact mail", interval 1 day).
   - Otherwise the mail is rejected. If such a mail comes from the site's own domain, the Worker also sends a warning event.
   - Mail is never forwarded.
3. **GlitchTip** sends its uptime alert by email when a day passes without a ping.

The site side is `functions/api/contact.js` in this repo (see the main README). Its Pages variables are `HEARTBEAT_TOKEN` and `HEARTBEAT_TO`; if either is missing, the site handles the request as an ordinary form post.

## Bank details check

Every 15 minutes the same Worker reads the live donate pages in all languages (`src/bank.js`). It checks that:

- the text of the bank sections matches the approved signature, one SHA-256 for all languages together (an unpublished language counts as absent);
- there is no IBAN elsewhere on those pages;
- scripts load only from the site itself, and the donation form posts to `/api/donate`.

If all is well it pings the GlitchTip heartbeat monitor "bethmyriam bank details" (interval 45 minutes, 2700 seconds). Otherwise it sends no ping, so GlitchTip raises the alarm, and it sends an event to the project `beth-myriam` with what is wrong, the text it found and that text's signature.

**On an alarm**, open the event and compare the text with the details the foundation has confirmed.

- Not a change you know about: treat it as forgery. Restore the page (Cloudflare Pages → Deployments → Rollback), then find out who made the change (`git log -- src/data/bank.json src/content/main src/data/ui.json`) and lock that login.
- A change you have confirmed by phone: set `BANK_SHA256_BETHMYRIAM` to the new signature, from the event (`signature_found`) or the Pages build log (`check-bank: … Signature:`). Read the text first; the signature alone proves nothing.

The approved signature is kept only in this Worker. Don't put it in the repo or the CMS: whoever could change the bank details could then approve them too.

Any change of wording in the bank section, and publishing or unpublishing a language, also needs a new signature.

What it can't see: changes made in the browser by the site's own script files, and a page that shows the monitor something else than visitors get.

## Adding a site

1. Add an entry to `SITES` in `src/index.js`.
2. Set the three secrets `HEARTBEAT_TOKEN_<SITE>`, `GT_HEARTBEAT_<SITE>` and `GT_DSN_<SITE>`.
3. Give the site's form a heartbeat path that mails `heartbeat+<site>@jsaops.net`.

   For the bank check: `bank` in `SITES`, plus `GT_HEARTBEAT_BANK_<SITE>` and `BANK_SHA256_<SITE>`.

## Deploy

Run `npx wrangler deploy` from this folder, logged in to the jsaops.net account. The Worker was first uploaded through the Cloudflare API with the same script and cron. The values are set in the dashboard under Workers & Pages → mail-heartbeat → Settings → Variables and Secrets. Use type Secret for them; `wrangler deploy` keeps them.

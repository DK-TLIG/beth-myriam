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

## Adding a site

1. Add an entry to `SITES` in `src/index.js`.
2. Set the three secrets `HEARTBEAT_TOKEN_<SITE>`, `GT_HEARTBEAT_<SITE>` and `GT_DSN_<SITE>`.
3. Give the site's form a heartbeat path that mails `heartbeat+<site>@jsaops.net`.

## Deploy

Run `npx wrangler deploy` from this folder, logged in to the jsaops.net account. The Worker was first uploaded through the Cloudflare API with the same script and cron. The three values are set in the dashboard under Workers & Pages → mail-heartbeat → Settings → Variables and Secrets. Use type Secret for them; `wrangler deploy` keeps them.

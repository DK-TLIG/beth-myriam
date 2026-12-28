// Mail heartbeat: proves end to end that a site's form mail still arrives.
//
// scheduled(): twice a day, ask each site to send a test mail
//   (POST <site>/api/contact with X-Heartbeat-Token). The site sends it through
//   its real Brevo path to heartbeat+<site>@jsaops.net. A failed request is
//   reported to the site's GlitchTip project at once.
// email(): Email Routing hands heartbeat@jsaops.net to this Worker. If the mail
//   passed DMARC for the site's domain, ping the site's GlitchTip heartbeat
//   monitor. GlitchTip alerts when no ping arrives within its interval.
//   Mail is never forwarded anywhere.
//
// The Worker also checks the bank details on the live site every 15 minutes: see
// bank.js.
//
// Secrets: HEARTBEAT_TOKEN_<SITE>, GT_HEARTBEAT_<SITE> (heartbeat URL),
// GT_DSN_<SITE> (GlitchTip project DSN). A site with a missing secret is skipped.

import { checkBank } from "./bank.js";

const MAIL_CRON = "0 6,18 * * *"; // the other cron checks the bank details

const SITES = {
  bethmyriam: { domain: "bethmyriam.org", endpoint: "https://bethmyriam.org/api/contact", bank: "https://bethmyriam.org" },
};

const secret = (env, prefix, site) => env[`${prefix}_${site.toUpperCase()}`];

export default {
  async scheduled(controller, env, ctx) {
    const sites = Object.keys(SITES);
    if (controller.cron === MAIL_CRON) {
      await Promise.all(sites.map((site) => trigger(site, env)));
    } else {
      await Promise.all(
        sites.filter((site) => SITES[site].bank).map((site) => checkBank(site, SITES[site].bank, env, { secret, report }))
      );
    }
  },

  async email(message, env, ctx) {
    const site = siteOf(message.to);
    const cfg = site && SITES[site];
    if (!cfg) {
      message.setReject("Unknown recipient");
      return;
    }
    const headers = await readHeaderBlock(message.raw);
    const ar = firstHeader(headers, "authentication-results");
    const verdict = checkAuth(ar, cfg.domain);
    if (!verdict.ok) {
      console.log(JSON.stringify({ site, rejected: verdict.reason, from: message.from, ar }));
      // A mail that claims to come from the site but fails DMARC means its
      // signing is broken: worth an alert of its own.
      if (/@/.test(message.from) && message.from.toLowerCase().endsWith("@" + cfg.domain)) {
        ctx.waitUntil(report(env, site, "warning", `Heartbeat mail from ${cfg.domain} failed: ${verdict.reason}`, { ar }));
      }
      message.setReject("Not accepted");
      return;
    }
    const url = secret(env, "GT_HEARTBEAT", site);
    if (!url) {
      console.log(JSON.stringify({ site, error: "GT_HEARTBEAT secret missing" }));
      return;
    }
    const res = await fetch(url, { method: "POST" });
    console.log(JSON.stringify({ site, received: true, heartbeat: res.status }));
  },
};

/** "heartbeat+bethmyriam@jsaops.net" → "bethmyriam" */
function siteOf(to) {
  const m = /^heartbeat\+([a-z0-9-]+)@jsaops\.net$/i.exec(String(to).trim());
  return m ? m[1].toLowerCase() : null;
}

async function trigger(site, env) {
  const token = secret(env, "HEARTBEAT_TOKEN", site);
  if (!token) return;
  const { endpoint } = SITES[site];
  let status = 0;
  let body = "";
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "X-Heartbeat-Token": token, "User-Agent": "jsaops-mail-heartbeat/1" },
      redirect: "manual",
    });
    status = res.status;
    body = (await res.text()).slice(0, 500);
    const data = JSON.parse(body);
    if (res.ok && data.ok === true) {
      console.log(JSON.stringify({ site, triggered: true }));
      return;
    }
  } catch (e) {
    body = body || String(e);
  }
  console.log(JSON.stringify({ site, triggered: false, status, body }));
  await report(env, site, "error", `Heartbeat trigger failed for ${endpoint}: HTTP ${status}`, {
    status,
    body,
    location: status >= 300 && status < 400 ? "redirect: heartbeat variables not set on the site?" : undefined,
  });
}

/** Read the header block (up to the first empty line) of a raw message. */
async function readHeaderBlock(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    const end = text.search(/\r?\n\r?\n/);
    if (end >= 0) {
      text = text.slice(0, end);
      break;
    }
    if (text.length > 256 * 1024) break;
  }
  reader.cancel().catch(() => {});
  return text;
}

/** First occurrence of a header field, unfolded. The topmost one is added by
 *  the receiving server (Cloudflare); later ones could come from the sender. */
function firstHeader(block, name) {
  const unfolded = block.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0 && line.slice(0, i).trim().toLowerCase() === name) return line.slice(i + 1).trim();
  }
  return null;
}

function checkAuth(ar, domain) {
  if (!ar) return { ok: false, reason: "no Authentication-Results" };
  const authserv = ar.split(";")[0].trim().toLowerCase();
  if (authserv !== "mx.cloudflare.net") return { ok: false, reason: `authserv-id ${authserv}` };
  const m = /\bdmarc=(\w+)[^;]*?header\.from=([^\s;]+)/i.exec(ar);
  if (!m) return { ok: false, reason: "no dmarc result" };
  if (m[1].toLowerCase() !== "pass") return { ok: false, reason: `dmarc=${m[1]}` };
  if (m[2].toLowerCase() !== domain) return { ok: false, reason: `header.from=${m[2]}` };
  return { ok: true };
}

/** Send one event to the site's GlitchTip project (Sentry store API). */
async function report(env, site, level, message, extra, check = "mail-heartbeat") {
  const dsn = secret(env, "GT_DSN", site);
  if (!dsn) return;
  const u = new URL(dsn);
  const project = u.pathname.replace(/^\/+|\/+$/g, "");
  const res = await fetch(`${u.origin}/api/${project}/store/`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=jsaops-mail-heartbeat/1, sentry_key=${u.username}`,
    },
    body: JSON.stringify({
      event_id: crypto.randomUUID().replace(/-/g, ""),
      timestamp: new Date().toISOString(),
      platform: "javascript",
      level,
      logger: check,
      message: { formatted: message },
      tags: { site, check },
      extra,
    }),
  });
  console.log(JSON.stringify({ site, reported: res.status }));
}

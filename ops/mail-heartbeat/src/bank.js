// Bank details check: do the live donate pages still show the approved accounts?
//
// The approved text is known here only as one SHA-256 (BANK_SHA256_<SITE>), so
// nobody with access to the website can approve a change. If everything is
// right, ping the GlitchTip heartbeat monitor (GT_HEARTBEAT_BANK_<SITE>).
// Otherwise stay silent, so GlitchTip raises the alarm, and send the details as
// an event.
import { LANGS, donatePath, findIbans, htmlText, signature, splitPage } from "../../bank-check.js";

// An ordinary browser, so the site can't easily treat the monitor differently.
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "en-GB,en;q=0.9",
};

/**
 * Checks the donate pages of a site.
 * failed: pages that couldn't be read. wrong: things that look tampered with.
 */
export async function inspect(origin, approved, fetchPage = fetch) {
  const failed = [];
  const wrong = [];
  const texts = {};
  await Promise.all(
    LANGS.map(async (lang) => {
      const path = donatePath(lang);
      texts[lang] = null;
      let html;
      try {
        const res = await fetchPage(origin + path, { headers: HEADERS, redirect: "manual" });
        if (res.status === 404 && lang !== "en") return; // language not published
        if (res.status !== 200) return void failed.push(`${path}: HTTP ${res.status}`);
        html = await res.text();
      } catch (e) {
        return void failed.push(`${path}: ${e}`);
      }
      const { section, rest } = splitPage(html);
      if (section === null) wrong.push(`${path}: no bank section`);
      else texts[lang] = htmlText(section);
      for (const iban of findIbans(htmlText(rest))) wrong.push(`${path}: IBAN outside the bank section: ${iban}`);
      wrong.push(...foreignCode(html, origin, path));
    })
  );
  const found = await signature(texts);
  if (!failed.length) {
    if (!approved) wrong.push("no approved signature set (BANK_SHA256)");
    else if (found !== approved.trim().toLowerCase()) wrong.push("bank details differ from the approved signature");
  }
  return { ok: !failed.length && !wrong.length, failed, wrong, texts, found };
}

/** Scripts from elsewhere, and forms that don't post to the site itself. */
function foreignCode(html, origin, path) {
  const out = [];
  const url = (v) => {
    try {
      return new URL(v.replace(/&amp;/g, "&"), origin + path);
    } catch {
      return null;
    }
  };
  const attr = (tag, name) => {
    const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    return m ? (m[1] ?? m[2] ?? m[3]) : null;
  };
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = attr(tag, "src");
    if (src !== null && url(src)?.origin !== origin) out.push(`${path}: script from elsewhere: ${src}`);
  }
  let donate = false;
  for (const [tag] of html.matchAll(/<form\b[^>]*>/gi)) {
    const action = attr(tag, "action") ?? "";
    const u = url(action);
    if (u?.origin !== origin) out.push(`${path}: form posts elsewhere: ${action}`);
    else if (u.pathname === "/api/donate") donate = true;
  }
  if (!donate) out.push(`${path}: donation form doesn't post to /api/donate`);
  for (const [tag] of html.matchAll(/<(?:button|input)\b[^>]*\sformaction\b[^>]*>/gi)) {
    if (url(attr(tag, "formaction") ?? "")?.origin !== origin) out.push(`${path}: button posts elsewhere`);
  }
  if (/<base\b/i.test(html)) out.push(`${path}: unexpected <base> tag`);
  if (/<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i.test(html)) out.push(`${path}: page redirects elsewhere`);
  return out;
}

export async function checkBank(site, origin, env, { secret, report }) {
  const r = await inspect(origin, secret(env, "BANK_SHA256", site));
  if (!r.ok) {
    console.log(JSON.stringify({ site, check: "bank-details", ok: false, failed: r.failed, wrong: r.wrong, found: r.found }));
    const tampered = r.wrong.length > 0;
    await report(
      env,
      site,
      tampered ? "error" : "warning",
      tampered ? `Bank details on ${origin} changed or look forged` : `Bank details on ${origin} could not be checked`,
      { wrong: r.wrong, failed: r.failed, signature_found: r.found, text_found: r.texts },
      "bank-details"
    );
    return;
  }
  const url = secret(env, "GT_HEARTBEAT_BANK", site);
  const status = url ? (await fetch(url, { method: "POST" })).status : "GT_HEARTBEAT_BANK missing";
  console.log(JSON.stringify({ site, check: "bank-details", ok: true, heartbeat: status }));
}

// Redirects for old WordPress URLs that _redirects can't express:
//   /?page_id=441, /?p=123, /?attachment_id=5, /?feed=rss2, /?cat=1, /?s=...
//   /wp-content/uploads/... -> /uploads/... (also resized "-300x200" variants)
//
// public/_routes.json limits Functions to "/", "/index.php", "/wp-content/*"
// and "/api/*", so normal page views never run this code.
import map from "../src/data/wp-map.json";
import { LOCALES } from "./_lib/lang.js";

const DEFAULT_LANG = "en";
const moved = (url, to) => Response.redirect(new URL(to, url).href, 301);

/** Language picked in the site's language switcher (cookie "bm_lang"). */
function chosenLang(request) {
  const m = (request.headers.get("Cookie") ?? "").match(/(?:^|;\s*)bm_lang=([a-z]{2})/);
  return m && LOCALES.includes(m[1]) ? m[1] : null;
}

/** Best site language from Accept-Language ("de-CH,de;q=0.9,en;q=0.8" → "de"). */
export function browserLang(header) {
  if (!header) return null;
  const prefs = header
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const q = Number(params.find((p) => p.trim().startsWith("q="))?.trim().slice(2) ?? 1);
      return { base: tag.split("-")[0], q: Number.isFinite(q) ? q : 0, i };
    })
    .filter((p) => p.base && p.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  return prefs.find((p) => LOCALES.includes(p.base))?.base ?? null;
}

export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  const q = url.searchParams;

  if (url.pathname === "/" || url.pathname === "/index.php") {
    const id = q.get("page_id") || q.get("p");
    if (id && map.ids[id]) return moved(url, map.ids[id]);
    const att = q.get("attachment_id");
    if (att && map.attachments[att]) return moved(url, map.attachments[att]);
    if (q.has("feed")) return moved(url, "/feed.xml");
    if (q.has("cat") || q.has("tag") || q.has("author") || q.has("m") || q.has("s")) return moved(url, "/blog/");
    if (url.pathname === "/index.php") return moved(url, "/");
    if (id) return moved(url, "/"); // unknown id

    // The home page follows the visitor's language: a choice made in the
    // language switcher (cookie) first, else the browser's preferences.
    // Only "/" redirects, so links to other pages always open as written.
    if (url.pathname === "/" && !url.search) {
      const lang = chosenLang(request) ?? browserLang(request.headers.get("Accept-Language"));
      if (lang && lang !== DEFAULT_LANG) {
        return new Response(null, {
          status: 302,
          headers: { Location: `/${lang}/`, "Cache-Control": "private, no-store", Vary: "Accept-Language, Cookie" },
        });
      }
      const res = await next();
      const out = new Response(res.body, res);
      out.headers.append("Vary", "Accept-Language, Cookie");
      return out;
    }
  }

  if (url.pathname.startsWith("/wp-content/uploads/")) {
    const rel = url.pathname.slice("/wp-content/uploads/".length).replace(/^sites\/\d+\//, "");
    const candidates = [`/uploads/${rel}`];
    // WordPress resized copies: name-300x200.jpg -> name.jpg
    const orig = rel.replace(/-\d+x\d+(\.[a-z0-9]+)$/i, "$1");
    if (orig !== rel) candidates.push(`/uploads/${orig}`);
    for (const c of candidates) {
      const res = await env.ASSETS.fetch(new URL(c, url.origin), { method: "HEAD" });
      if (res.ok) return moved(url, c);
    }
    return new Response("Not found", { status: 404 });
  }

  return next();
}

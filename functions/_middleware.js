// Redirects for old WordPress URLs that _redirects can't express:
//   /?page_id=441, /?p=123, /?attachment_id=5, /?feed=rss2, /?cat=1, /?s=...
//   /wp-content/uploads/... -> /uploads/... (also resized "-300x200" variants)
//
// public/_routes.json limits Functions to "/", "/index.php", "/wp-content/*"
// and "/api/*", so normal page views never run this code.
import map from "../src/data/wp-map.json";

const moved = (url, to) => Response.redirect(new URL(to, url).href, 301);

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

// Checks that every old WordPress URL resolves or redirects on a running site
// and ticks off source/checklist.md.
//
//   npm run preview                     (in another terminal)
//   node scripts/check-urls.mjs [base]  (default http://127.0.0.1:8788)

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = (process.argv[2] || "http://127.0.0.1:8788").replace(/\/$/, "");
const map = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/wp-map.json"), "utf8"));
const checklistFile = path.join(ROOT, "source/checklist.md");

/** Follow redirects manually; return final status and the chain. */
async function resolve(url, max = 5) {
  const chain = [];
  let current = BASE + url;
  for (let i = 0; i <= max; i++) {
    const res = await fetch(current, { redirect: "manual" });
    chain.push(`${res.status} ${current.replace(BASE, "")}`);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) break;
      const next = new URL(loc, current);
      if (next.origin !== new URL(BASE).origin) return { status: res.status, chain, external: next.href };
      current = next.href.split("#")[0];
      continue;
    }
    return { status: res.status, chain };
  }
  return { status: 0, chain };
}

const failures = [];
async function expectOk(url, label = url) {
  const r = await resolve(url);
  const ok = r.status === 200;
  if (!ok) failures.push(`${label}: ${r.chain.join(" → ")}`);
  return ok;
}

// 1. Pages and posts from the export (old path and ?page_id=/?p=)
const lines = fs.readFileSync(checklistFile, "utf8").split("\n");
let checked = 0, passed = 0;
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(/^- \[[ x]\] (page|post) (\d+) `([^`]+)`/);
  if (!m) continue;
  const [, type, id, oldPath] = m;
  const param = type === "page" ? "page_id" : "p";
  const a = await expectOk(oldPath);
  const b = await expectOk(`/?${param}=${id}`);
  const c = await expectOk(`/?p=${id}`);
  const ok = a && b && c;
  lines[i] = lines[i].replace(/^- \[[ x]\]/, ok ? "- [x]" : "- [ ]");
  checked++;
  if (ok) passed++;
}
fs.writeFileSync(checklistFile, lines.join("\n"));

// 2. Old media URLs (every attachment), plus a resized variant of each image
let media = 0;
for (const url of Object.values(map.attachments)) {
  if (!/\.(jpe?g|png|gif|webp)$/i.test(url)) continue;
  if (url.endsWith("/woocommerce-placeholder.png")) continue; // WooCommerce default, never uploaded
  const old = url.replace(/^\/uploads\//, "/wp-content/uploads/");
  await expectOk(old);
  await expectOk(old.replace(/(\.[a-z]+)$/i, "-300x200$1"), `${old} (resized)`);
  media++;
}

// 3. WordPress odds and ends
const misc = [
  "/feed/", "/feed", "/?feed=rss2", "/comments/feed/", "/category/uncategorized/", "/tag/charity/",
  "/author/doros/", "/2019/03/", "/blog/page/2/", "/index.php", "/?s=food", "/?cat=1",
  "/donate/", "/donate-now/?amount=18&frequency=monthly", "/donate-now/thanks/", "/sitemap-index.xml",
  "/robots.txt", "/admin/", "/admin/config.yml",
];
for (const u of misc) await expectOk(u);

// 4. Every page in the sitemap (all languages: /, /fr/, /es/, /de/)
let sitemap = 0;
const smFile = path.join(ROOT, "dist/sitemap-0.xml");
if (fs.existsSync(smFile)) {
  for (const m of fs.readFileSync(smFile, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)) {
    await expectOk(new URL(m[1]).pathname);
    sitemap++;
  }
}

console.log(`pages/posts: ${passed}/${checked} ok (old path, ?page_id= and ?p=)`);
console.log(`media: ${media} attachments checked (original + resized URL)`);
console.log(`misc: ${misc.length} URLs checked`);
console.log(`sitemap: ${sitemap} pages checked (every language)`);
if (failures.length) {
  console.log(`\n${failures.length} failure(s):`);
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
console.log("all good");

// One-off importer: WordPress export + rendered mirror -> Astro content.
//
//   node scripts/import-wp.mjs            (content + images)
//   node scripts/import-wp.mjs --images   (only re-sync images referenced in src/;
//                                          runs before every build to record
//                                          sizes of images uploaded in Sveltia)
//
// Metadata (title, date, slug, excerpt, featured/header image) comes from
// source/export.xml. Body HTML comes from the rendered page in source/mirror,
// because most pages are built from theme shortcodes (WPBakery / nd-shortcodes)
// whose text only exists after rendering. Shortcodes are therefore never
// emulated: we take the rendered HTML and convert it to Markdown.
//
// Outputs:
//   src/content/{posts,pages,locations}/*.md
//   src/data/wp-map.json      old WP ids/paths -> new paths (used by redirects)
//   public/uploads/...        optimised copies of every referenced image
//   src/data/image-sizes.json width/height of every image (for CLS-free <img>)
//   source/checklist.md       one line per exported page/post with its new URL

import fs from "node:fs";
import path from "node:path";
import { parse } from "node-html-parser";
import TurndownService from "turndown";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXPORT = path.join(ROOT, "source/export.xml");
const MIRROR = path.join(ROOT, "source/mirror/www.bethmyriam.org");
const UPLOADS_SRC = path.join(ROOT, "source/uploads");
const UPLOADS_DST = path.join(ROOT, "public/uploads");
const CONTENT = path.join(ROOT, "src/content");
const DATA = path.join(ROOT, "src/data");

// ---------------------------------------------------------------------------
// What happens to each published page (by WordPress post ID).
// Posts are always imported. Anything not listed here fails loudly.
// ---------------------------------------------------------------------------
const SPECIAL = {
  // Rebuilt as Astro pages with editable data (src/data, src/content/main).
  8490: "/",
  439: "/mission/",
  1376: "/locations/",
  441: "/become-a-volunteer/",
  8: "/about-us/",
  14: "/contact/",
  12: "/blog/",
  9163: "/donate-now/",
};
const PAGES = [1894 /* newsletter-welcome */];
const LOCATIONS = [
  1651, 1767, 1770, 1774, 1778, 1784, 1792, 1793, 1794, 1795, 1796, 1798, 1799,
  1805, 1806, 1813, 1816, 1822, 1823, 1827, 8121, 9340, 10559, 10571, 10587,
  10592, 62279, 63401,
];
const THANKS = "/donate-now/thanks/";
const REDIRECT = {
  // theme demo / lorem-ipsum pages
  2: "/", 6: "/", 588: "/", 592: "/", 594: "/", 1069: "/", 427: "/",
  429: "/", 431: "/", 433: "/contact/", 435: "/", 10: "/donate-now/",
  // copies of the home page
  590: "/", 10602: "/", 70117: "/",
  // WooCommerce / old payment plugins
  680: "/donate-now/", 681: "/donate-now/", 682: "/donate-now/",
  683: "/donate-now/", 2189: "/donate-now/", 2155: "/donate-now/",
  2186: THANKS, 2187: "/donate-now/", 2188: THANKS,
  // GiveWP donor pages -> new form (shows the Stripe customer-portal link).
  // Donor Dashboard and Subscriptions (linked from GiveWP's emails to monthly
  // donors) -> the cancel page, which also links to the portal.
  32: "/donate-now/", 34: THANKS, 6968: THANKS, 6969: "/donate-now/",
  6970: "/donate-now/", 39291: "/donate-now/cancel/", 7040: "/donate-now/cancel/",
  7619: "/donate-now/", 9193: "/donate-now/",
  // bank details live on the donate page only (one place to maintain)
  1928: "/donate-now/#bank-transfer",
  // newsletter plugin pages -> signup form on the home page
  2467: "/#newsletter", 2752: "/#newsletter",
};

// Theme sections at the end of a page that no longer make sense on their own
// (decorative icon rows, a "Drop us a line" heading whose form was a widget).
const TRIM = {};

// ---------------------------------------------------------------------------
// Export parsing (regex based: the file contains serialized PHP with NUL
// bytes that strict XML parsers reject).
// ---------------------------------------------------------------------------
function readExport() {
  const xml = fs.readFileSync(EXPORT, "utf8");
  const items = xml.split("<item>").slice(1).map((raw) => raw.split("</item>")[0]);
  const tag = (raw, t) => {
    const m = raw.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`));
    return m ? m[1] : "";
  };
  const meta = (raw) => {
    const out = {};
    for (const m of raw.matchAll(
      /<wp:meta_key><!\[CDATA\[([^\]]*)\]\]><\/wp:meta_key>\s*<wp:meta_value><!\[CDATA\[([\s\S]*?)\]\]><\/wp:meta_value>/g
    )) out[m[1]] = m[2];
    return out;
  };
  return items.map((raw) => ({
    id: Number(tag(raw, "wp:post_id")),
    type: tag(raw, "wp:post_type"),
    status: tag(raw, "wp:status"),
    title: decode(tag(raw, "title")),
    link: tag(raw, "link"),
    slug: tag(raw, "wp:post_name"),
    date: tag(raw, "wp:post_date"),
    excerpt: decode(tag(raw, "excerpt:encoded")).trim(),
    attachmentUrl: tag(raw, "wp:attachment_url"),
    meta: meta(raw),
  }));
}

function decode(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#039;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

// ---------------------------------------------------------------------------
// URL rewriting
// ---------------------------------------------------------------------------
const OLD_HOST = /^(?:https?:)?\/\/(?:www\.)?bethmyriam\.(?:org|wpengine\.com)/i;
let idToPath = {}; // wp id -> new path
let slugToPath = {}; // old path "/slug/" -> new path
const usedImages = new Set();

function uploadsPath(u) {
  const m = u.match(/wp-content\/uploads\/(.+?)(?:[?#].*)?$/);
  if (!m) return null;
  // Theme demo images were hot-linked from the vendor's multisite demo
  // (.../uploads/sites/3/2017/04/x.jpg); the same files exist in our uploads.
  const rel = decodeURIComponent(m[1]).replace(/^sites\/\d+\//, "");
  usedImages.add(rel);
  return `/uploads/${rel}`;
}

// href/src found in a mirror file -> new site URL
function rewriteUrl(url, mirrorFile) {
  if (!url) return url;
  url = url.trim();
  if (/^(mailto:|tel:|#|javascript:)/i.test(url)) return url;
  const up = uploadsPath(url);
  if (up) return up;

  let p;
  if (OLD_HOST.test(url)) p = url.replace(OLD_HOST, "") || "/";
  else if (/^[a-z]+:/i.test(url) || url.startsWith("//")) return url; // external
  else {
    // mirror-relative link
    const abs = path.resolve(path.dirname(mirrorFile), decodeURIComponent(url.split("#")[0]));
    p = "/" + path.relative(MIRROR, abs).split(path.sep).join("/");
    const hash = url.includes("#") ? "#" + url.split("#")[1] : "";
    p += hash;
  }
  const [base, hash = ""] = p.split("#");
  let q = base;
  // index.html?p=123.html  /  ?page_id=123  /  ?p=123
  const idm = q.match(/[?&](?:p|page_id)=(\d+)/);
  if (idm) {
    const np = idToPath[idm[1]];
    if (np) return np + (hash ? "#" + hash : "");
  }
  q = q.replace(/index\.html$/, "").replace(/\.html$/, "/");
  if (!q.endsWith("/")) q += "/";
  if (!q.startsWith("/")) q = "/" + q;
  q = slugToPath[q] ?? q;
  return q + (hash ? "#" + hash : "");
}

// ---------------------------------------------------------------------------
// HTML -> Markdown
// ---------------------------------------------------------------------------
const td = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  emDelimiter: "*",
});
td.remove(["script", "style", "noscript", "form", "iframe", "button", "input", "select", "textarea"]);
// Bare <span>/<div> wrappers are dropped by turndown already; drop empty links.
td.addRule("emptyLink", {
  filter: (n) => n.nodeName === "A" && !n.textContent.trim() && !n.querySelector("img"),
  replacement: () => "",
});

function mirrorFileFor(item) {
  const p = item.link.replace(/^https?:\/\/[^/]+/, "").replace(/^\/|\/$/g, "");
  for (const f of [path.join(MIRROR, p, "index.html"), path.join(MIRROR, p + ".html")]) {
    if (fs.existsSync(f)) return f;
  }
  throw new Error(`No mirror file for ${item.id} ${item.link}`);
}

function extractBody(item, { dropFirstImage = false } = {}) {
  const file = mirrorFileFor(item);
  const doc = parse(fs.readFileSync(file, "utf8"));
  const root = doc.querySelector(`#post-${item.id}`);
  if (!root) throw new Error(`#post-${item.id} not found in ${file}`);

  root.querySelectorAll(
    "script, style, noscript, form, #nd_options_comments_form, .comment-respond, .sharedaddy"
  ).forEach((n) => n.remove());
  // spacer divs
  root.querySelectorAll("div").forEach((d) => {
    if (/nd_options_height_\d+|nicdark_section/.test(d.getAttribute("class") || "") && !d.text.trim() && !d.querySelector("img")) d.remove();
  });
  // page title is rendered by the layout
  const h1 = root.querySelector("h1");
  if (h1 && h1.text.trim() === decode(item.title).trim()) h1.remove();
  // "Back to Locations" buttons are part of the location layout now
  root.querySelectorAll("a").forEach((a) => {
    if (/back to locations/i.test(a.text)) (a.closest(".vc_btn3-container") || a).remove();
  });

  let firstImage = null;
  if (dropFirstImage) {
    const img = root.querySelector("img");
    if (img) {
      firstImage = rewriteUrl(img.getAttribute("src"), file);
      (img.closest(".wpb_single_image") || img).remove();
    }
  }

  root.querySelectorAll("a").forEach((a) => a.setAttribute("href", rewriteUrl(a.getAttribute("href"), file)));
  root.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("data-src") || img.getAttribute("src");
    img.setAttribute("src", rewriteUrl(src, file));
    img.removeAttribute("srcset");
    img.removeAttribute("sizes");
    if (!img.getAttribute("alt")) img.setAttribute("alt", "");
  });

  let md = td.turndown(root.innerHTML);
  if (TRIM[item.id]) md = md.replace(TRIM[item.id], "");
  md = md
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\s*\*\*\s*\*\*\s*$/gm, "")
    .trim();
  return { md, firstImage, file };
}

function plainText(md) {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_>`-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
function describe(text, max = 155) {
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

// ---------------------------------------------------------------------------
// Frontmatter writer (JSON strings are valid YAML scalars)
// ---------------------------------------------------------------------------
function frontmatter(obj) {
  const lines = ["---"];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
    if (Array.isArray(v)) {
      lines.push(`${k}:`);
      for (const x of v) lines.push(`  - ${JSON.stringify(x)}`);
    } else lines.push(`${k}: ${typeof v === "string" ? JSON.stringify(v) : v}`);
  }
  lines.push("---", "");
  return lines.join("\n");
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// ---------------------------------------------------------------------------
// Locations index: continent, card title, excerpt, card image per location
// ---------------------------------------------------------------------------
function readLocationCards() {
  const file = path.join(MIRROR, "locations/index.html");
  const doc = parse(fs.readFileSync(file, "utf8"));
  const root = doc.querySelector("#post-1376");
  const cards = {};
  let continent = null;
  let order = 0;
  for (const el of root.querySelectorAll("h2, .wpb_column")) {
    if (el.tagName === "H2" && el.id) {
      continent = el.id;
      continue;
    }
    if (el.tagName !== "DIV") continue;
    const a = el.querySelectorAll("a").find((x) => /read more/i.test(x.text));
    const h = el.querySelector("h2");
    if (!a || !h) continue;
    const target = rewriteUrl(a.getAttribute("href"), file);
    const id = Object.keys(idToPath).find((k) => idToPath[k] === target);
    if (!id || cards[id]) continue;
    const img = el.querySelector("img");
    cards[id] = {
      continent,
      cardTitle: decode(h.text.trim()),
      excerpt: decode(el.querySelector(".wpb_text_column")?.text.trim() || "").replace(/\s+/g, " "),
      cardImage: img ? rewriteUrl(img.getAttribute("src"), file) : undefined,
      order: order++,
    };
  }
  return cards;
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------
async function syncImages() {
  // Also pick up anything referenced from hand-written data/content files.
  const scan = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) scan(f);
      else if (/\.(md|json|astro|ya?ml)$/.test(e.name) && !["image-sizes.json", "wp-map.json"].includes(e.name)) {
        for (const m of fs.readFileSync(f, "utf8").matchAll(/\/uploads\/([^\s"')\]]+\.(?:jpe?g|png|gif|webp|svg|mp4))/gi)) {
          usedImages.add(decodeURIComponent(m[1]));
        }
      }
    }
  };
  scan(path.join(ROOT, "src"));

  const sizesFile = path.join(DATA, "image-sizes.json");
  const sizes = fs.existsSync(sizesFile) ? JSON.parse(fs.readFileSync(sizesFile, "utf8")) : {};
  const missing = [];
  let bytesIn = 0, bytesOut = 0, n = 0;
  for (const rel of [...usedImages].sort()) {
    const src = path.join(UPLOADS_SRC, rel);
    const dst = path.join(UPLOADS_DST, rel);
    const key = `/uploads/${rel}`;
    if (!fs.existsSync(src)) {
      // Not from WordPress (e.g. uploaded in Sveltia): just record its size.
      if (!fs.existsSync(dst)) missing.push(key);
      else if (!sizes[key] && /\.(jpe?g|png|webp|gif)$/i.test(rel)) {
        const meta = await sharp(dst).metadata().catch(() => null);
        if (meta?.width) sizes[key] = [meta.width, meta.height];
      }
      continue;
    }
    if (fs.existsSync(dst) && sizes[key]) continue; // already done
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const ext = path.extname(rel).toLowerCase();
    const input = fs.readFileSync(src);
    bytesIn += input.length;
    let out = input;
    if ([".jpg", ".jpeg", ".png", ".webp"].includes(ext)) {
      let img = sharp(input, { failOn: "none" }).rotate();
      const m = await img.metadata();
      if (m.width > 2000) img = img.resize({ width: 2000 });
      if (ext === ".png") img = img.png({ compressionLevel: 9, effort: 10 });
      else if (ext === ".webp") img = img.webp({ quality: 80 });
      else img = img.jpeg({ quality: 80, mozjpeg: true });
      const buf = await img.toBuffer();
      if (buf.length < input.length) out = buf;
      const meta = await sharp(out).metadata();
      sizes[key] = [meta.width, meta.height];
    }
    bytesOut += out.length;
    fs.writeFileSync(dst, out);
    n++;
  }
  write(sizesFile, JSON.stringify(sizes, null, 0).replace(/\],/g, "],\n") + "\n");
  if (!n && process.argv.includes("--images")) return console.log(`images: ${Object.keys(sizes).length} sizes known`);
  console.log(`images: ${usedImages.size} referenced, ${n} written (${(bytesIn / 1e6).toFixed(1)} MB -> ${(bytesOut / 1e6).toFixed(1)} MB)`);
  if (missing.length) {
    console.log(`images missing from source/uploads (${missing.length}):`);
    for (const m of missing) console.log("  " + m);
  }
}

// ---------------------------------------------------------------------------
async function main() {
  if (process.argv.includes("--images")) return syncImages();

  const items = readExport();
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const published = items.filter((i) => ["page", "post"].includes(i.type) && i.status === "publish");

  // 1. Decide every new path first (links between pages need the full map).
  for (const it of published) {
    const oldPath = new URL(it.link).pathname;
    let np;
    if (SPECIAL[it.id]) np = SPECIAL[it.id];
    else if (REDIRECT[it.id]) np = REDIRECT[it.id];
    else if (it.type === "post" || PAGES.includes(it.id) || LOCATIONS.includes(it.id)) np = oldPath;
    else throw new Error(`Unclassified page ${it.id} ${it.link} - add it to SPECIAL/PAGES/LOCATIONS/REDIRECT`);
    idToPath[it.id] = np;
    slugToPath[oldPath] = np;
  }
  // The old menu points the "Volunteer" post slug at the page.
  const cards = readLocationCards();

  // 2. Convert content.
  // Replace the English files only; translations in fr/, es/, de/ subfolders stay.
  for (const dir of ["posts", "pages", "locations"]) {
    const d = path.join(CONTENT, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) if (f.endsWith(".md")) fs.rmSync(path.join(d, f));
  }
  const checklist = [];
  const attachmentUrl = (id) => (id && byId[id] ? uploadsPath(byId[id].attachmentUrl) : undefined);
  const headerImage = (it) => {
    const u = it.meta.nd_options_meta_box_page_header_img || it.meta.nd_options_meta_box_post_header_img;
    return u ? uploadsPath(u) : undefined;
  };

  for (const it of published) {
    const oldPath = new URL(it.link).pathname;
    const np = idToPath[it.id];
    const slug = oldPath.replace(/^\/|\/$/g, "");
    const date = it.date.slice(0, 10);

    if (it.type === "post") {
      const { md } = extractBody(it);
      const text = plainText(md);
      const excerpt = it.excerpt || describe(text, 220);
      write(path.join(CONTENT, "posts", slug + ".md"), frontmatter({
        title: it.title, slug, date, excerpt,
        featuredImage: attachmentUrl(it.meta._thumbnail_id),
        headerImage: headerImage(it),
        description: describe(it.excerpt || text),
        wpId: it.id,
      }) + md + "\n");
      checklist.push([it, np, "post"]);
    } else if (LOCATIONS.includes(it.id)) {
      const { md: rawMd, firstImage } = extractBody(it, { dropFirstImage: true });
      // Images at the top of a location were WordPress's left image column:
      // keep them as a `gallery` list (shown under the main photo), not in the text.
      const gallery = [];
      const md = rawMd.replace(/^(?:\s*!\[[^\]]*\]\(([^ )]+)[^)]*\)\s*)+/, (block) => {
        for (const m of block.matchAll(/!\[[^\]]*\]\(([^ )]+)/g)) gallery.push(m[1]);
        return "";
      });
      const c = cards[it.id] || {};
      const text = plainText(md);
      write(path.join(CONTENT, "locations", slug + ".md"), frontmatter({
        title: it.title, slug, date,
        cardTitle: c.cardTitle || it.title,
        continent: c.continent || "Other",
        order: c.order ?? 999,
        excerpt: c.excerpt || describe(text, 220),
        featuredImage: firstImage || c.cardImage,
        gallery,
        cardImage: c.cardImage || firstImage,
        headerImage: headerImage(it),
        description: describe(c.excerpt || text),
        wpId: it.id,
      }) + md + "\n");
      checklist.push([it, np, `location (${c.continent || "not on the locations index"})`]);
    } else if (PAGES.includes(it.id)) {
      const { md } = extractBody(it);
      const text = plainText(md);
      write(path.join(CONTENT, "pages", slug + ".md"), frontmatter({
        title: it.title, slug, date,
        excerpt: it.excerpt || describe(text, 220),
        headerImage: headerImage(it),
        description: describe(it.excerpt || text),
        wpId: it.id,
      }) + md + "\n");
      checklist.push([it, np, "page"]);
    } else if (SPECIAL[it.id]) {
      checklist.push([it, np, "rebuilt page"]);
      // Keep header images of rebuilt pages for reference.
      const h = headerImage(it);
      if (h) usedImages.add(h.replace(/^\/uploads\//, ""));
    } else {
      checklist.push([it, np, "redirect"]);
    }
  }

  // 3. Map for redirects/middleware: ids, old paths, attachment ids.
  const attachments = {};
  for (const it of items) if (it.type === "attachment" && it.attachmentUrl) {
    const m = it.attachmentUrl.match(/wp-content\/uploads\/(.+)$/);
    if (m) attachments[it.id] = `/uploads/${m[1]}`;
  }
  // Copy the whole media library (original files), not only what pages use,
  // so old image links keep working and editors see it in Sveltia.
  for (const url of Object.values(attachments)) if (/\.(jpe?g|png|gif|webp|svg|mp4|pdf)$/i.test(url)) usedImages.add(decodeURIComponent(url.replace(/^\/uploads\//, "")));
  const paths = {};
  for (const [o, n] of Object.entries(slugToPath)) if (o !== n) paths[o] = n;
  write(path.join(DATA, "wp-map.json"), JSON.stringify({ ids: idToPath, paths, attachments }, null, 2) + "\n");

  // 4. public/_redirects (path-based). Query-string URLs (?page_id=, ?p=) and
  // /wp-content/uploads/... are handled by functions/_middleware.js.
  const lines = [
    "# Generated by scripts/import-wp.mjs from source/export.xml. Re-run the importer to regenerate.",
    "# Old WordPress pages that were merged or retired:",
  ];
  for (const [o, n] of Object.entries(paths).sort()) {
    lines.push(`${o} ${n} 301`);
    lines.push(`${o.replace(/\/$/, "")} ${n} 301`);
  }
  lines.push(
    "",
    "# WordPress feeds, archives and leftovers",
    "/feed /feed.xml 301",
    "/feed/ /feed.xml 301",
    "/comments/feed/ /feed.xml 301",
    "/:slug/feed/ /:slug/ 301",
    "/category/* /blog/ 301",
    "/tag/* /blog/ 301",
    "/author/* /blog/ 301",
    "/page/* /blog/ 301",
    "/blog/page/* /blog/ 301",
    ...["2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"].map((y) => `/${y}/* /blog/ 301`),
    "/donate /donate-now/ 301",
    "/donate/ /donate-now/ 301",
    "/our-work/ /mission/ 301",
    "/wp-admin/* / 302",
    "/wp-login.php / 302",
  );
  write(path.join(ROOT, "public/_redirects"), lines.join("\n") + "\n");

  // 5. Checklist
  const rows = checklist
    .sort((a, b) => a[0].type.localeCompare(b[0].type) || a[0].id - b[0].id)
    .map(([it, np, kind]) => `- [ ] ${it.type} ${it.id} \`${new URL(it.link).pathname}\` → \`${np}\` (${kind}) — ${it.title}`);
  write(path.join(ROOT, "source/checklist.md"),
    `# Migration checklist\n\nGenerated by scripts/import-wp.mjs from export.xml: every published page and post.\n` +
    `\`scripts/check-urls.mjs\` ticks these off against the built site.\n\n${rows.join("\n")}\n`);

  console.log(`content: ${checklist.filter((c) => c[2] === "post").length} posts, ` +
    `${checklist.filter((c) => c[2] === "page").length} pages, ` +
    `${checklist.filter((c) => c[2].startsWith("location")).length} locations, ` +
    `${checklist.filter((c) => c[2] === "rebuilt page").length} rebuilt, ` +
    `${checklist.filter((c) => c[2] === "redirect").length} redirects`);
  const orphans = LOCATIONS.filter((id) => !cards[id]);
  if (orphans.length) console.log("locations not on the locations index:", orphans.map((id) => byId[id].link).join(" "));

  await syncImages();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

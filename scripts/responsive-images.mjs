// Responsive AVIF and WebP copies of the images on the published pages.
//
// Runs after every build (`postbuild`, after optimize-dist-images.mjs) on
// dist/ only; the repository and the original uploads are never changed.
//
//   <img src="/uploads/x.jpg" …>
//     → <picture><source type="image/avif" srcset="/_img/x-<hash>-400.avif 400w, …" sizes="…">
//                <source type="image/webp" srcset="…webp…" sizes="…"><img src="/uploads/x.jpg" …></picture>
//   style="background-image:url('/uploads/x.jpg')"
//     → the original first, then image-set() with AVIF/WebP copies (max 1600 px wide)
//
// Each browser takes the first format it supports; old ones keep the original. The copies are named after
// the content of the original, so /_img/* can be cached for a year
// (public/_headers). They are kept between builds (see cacheDir); a build
// without that cache encodes everything again (~1 minute).
// `sizes`: kept if a component sets it; otherwise "auto, 100vw" for lazy
// images (the browser uses the laid-out size) and "100vw" for the rest.
// CSS: `picture { display: contents }` keeps layouts as they were.
//
//   node scripts/responsive-images.mjs [dist]

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";

const WIDTHS = [400, 800, 1200, 1600, 2000];
const FORMATS = {
  avif: (img) => img.avif({ quality: 50, effort: 2 }), // effort 2: same size as the default, ~8× faster
  webp: (img) => img.webp({ quality: 78 }),
};
const BG_MAX = 1600;
const dist = path.resolve(process.argv[2] ?? "dist");
// Inside Astro's cache folder, which Cloudflare Pages keeps between builds
// when build caching is on (Settings → Builds → Build cache).
const cacheDir = path.resolve("node_modules/.astro/responsive-images");
const outDir = path.join(dist, "_img");
fs.mkdirSync(cacheDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "admin") walk(p); }
    else if (e.name.endsWith(".html")) pages.push(p);
  }
})(dist);

const isUpload = (src) => /^\/uploads\/[^"'?#]+\.(jpe?g|png|webp)$/i.test(src);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const unesc = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Copies of one upload: { avif: [{ url, width }], webp: […] } (widest last), or null to leave it alone. */
const variantsOf = new Map();
async function variants(src) {
  if (variantsOf.has(src)) return variantsOf.get(src);
  let result = null;
  try {
    const file = path.join(dist, decodeURI(src));
    const input = fs.readFileSync(file);
    const meta = await sharp(input, { failOn: "none" }).metadata();
    if ((meta.pages ?? 1) === 1 && meta.width) {
      const width = meta.autoOrient?.width ?? meta.width;
      const hash = crypto.createHash("sha1").update(input).digest("hex").slice(0, 10);
      const base = path.basename(file, path.extname(file)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "img";
      result = {};
      for (const [ext, encode] of Object.entries(FORMATS)) {
        const list = [];
        for (const w of [...WIDTHS.filter((w) => w < width), width]) {
          const name = `${base}-${hash}-${w}.${ext}`;
          const cached = path.join(cacheDir, name);
          if (!fs.existsSync(cached)) {
            const buf = await encode(sharp(input, { failOn: "none" }).rotate().resize({ width: w, withoutEnlargement: true })).toBuffer();
            fs.writeFileSync(cached, buf);
          }
          list.push({ name, url: `/_img/${name}`, width: w, bytes: fs.statSync(cached).size });
        }
        // Only a format that beats the original at full size is offered (and published).
        if (list.at(-1).bytes < input.length) {
          for (const x of list) fs.copyFileSync(path.join(cacheDir, x.name), path.join(outDir, x.name));
          result[ext] = list;
        }
      }
      if (!Object.keys(result).length) result = null;
    }
  } catch (e) {
    console.warn(`responsive-images: could not process ${src}: ${e.message}`);
  }
  variantsOf.set(src, result);
  return result;
}

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

let imgs = 0, bgs = 0;
for (const page of pages) {
  const html = fs.readFileSync(page, "utf8");
  let out = "";
  let last = 0;

  // <img> → <picture>; style="…url('/uploads/…')…" → + image-set()
  const re = /<picture\b[\s\S]*?<\/picture>|<img\b[^>]*>|\sstyle="([^"]*url\([^"]*)"/g;
  for (const m of html.matchAll(re)) {
    const [whole, style] = m;
    let repl = whole;
    if (whole.startsWith("<img")) {
      const src = attr(whole, "src");
      if (src && isUpload(src) && !attr(whole, "srcset")) {
        const v = await variants(src);
        if (v) {
          const sizes = attr(whole, "sizes") ?? (attr(whole, "loading") === "lazy" ? "auto, 100vw" : "100vw");
          const sources = Object.entries(v).map(([ext, list]) => {
            const srcset = list.map((x) => `${x.url} ${x.width}w`).join(", ");
            return `<source type="image/${ext}" srcset="${esc(srcset)}" sizes="${esc(sizes)}">`;
          });
          repl = `<picture>${sources.join("")}${whole}</picture>`;
          imgs++;
        }
      }
    } else if (style !== undefined) {
      const css = unesc(style);
      const u = css.match(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/)?.[1];
      if (u && isUpload(u) && !css.includes("image-set")) {
        const v = await variants(u);
        if (v) {
          const pick = (list) => [...list].reverse().find((x) => x.width <= BG_MAX) ?? list[0];
          const type = /\.png$/i.test(u) ? "image/png" : /\.webp$/i.test(u) ? "image/webp" : "image/jpeg";
          const options = Object.entries(v).map(([ext, list]) => `url('${pick(list).url}') type('image/${ext}')`);
          const set = `background-image:image-set(${[...options, `url('${u}') type('${type}')`].join(", ")})`;
          repl = ` style="${esc(css.replace(/;?\s*$/, "") + ";" + set)}"`;
          bgs++;
        }
      }
    }
    out += html.slice(last, m.index) + repl;
    last = m.index + whole.length;
  }
  out += html.slice(last);
  if (out !== html) fs.writeFileSync(page, out);
}

const files = fs.readdirSync(outDir);
const total = files.reduce((n, f) => n + fs.statSync(path.join(outDir, f)).size, 0);
console.log(`responsive-images: ${imgs} <img> and ${bgs} backgrounds on ${pages.length} pages; ${files.length} AVIF/WebP files (${Math.round(total / 1024 / 1024)} MB)`);

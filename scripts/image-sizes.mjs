// Records the width and height of every image the site uses, so pages can
// give each <img> its size (no layout shift while loading). Runs before every
// build (`prebuild` in package.json) and only adds images it hasn't seen yet,
// e.g. new uploads from Sveltia.
//
//   node scripts/image-sizes.mjs
//
// Output: src/data/image-sizes.json  { "/uploads/…": [width, height], … }

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const UPLOADS = path.join(ROOT, "public/uploads");
const FILE = path.join(ROOT, "src/data/image-sizes.json");

// Every /uploads/… image named in content, data, pages or the CMS config.
const used = new Set();
const scan = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) scan(f);
    else if (/\.(md|json|astro|ya?ml)$/.test(e.name) && !["image-sizes.json", "wp-map.json"].includes(e.name)) {
      for (const m of fs.readFileSync(f, "utf8").matchAll(/\/uploads\/([^\s"')\]]+\.(?:jpe?g|png|gif|webp|svg|mp4))/gi)) {
        used.add(decodeURIComponent(m[1]));
      }
    }
  }
};
scan(path.join(ROOT, "src"));

const sizes = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {};
const missing = [];
let added = 0;
for (const rel of [...used].sort()) {
  const key = `/uploads/${rel}`;
  const file = path.join(UPLOADS, rel);
  if (!fs.existsSync(file)) { missing.push(key); continue; }
  if (sizes[key] || !/\.(jpe?g|png|webp|gif)$/i.test(rel)) continue;
  const meta = await sharp(file).metadata().catch(() => null);
  if (meta?.width) { sizes[key] = [meta.width, meta.height]; added++; }
}

if (added) fs.writeFileSync(FILE, JSON.stringify(sizes, null, 0).replace(/\],/g, "],\n") + "\n");
console.log(`image-sizes: ${Object.keys(sizes).length} known, ${added} added`);
if (missing.length) {
  console.log(`image-sizes: referenced but not in public/uploads (${missing.length}):`);
  for (const m of missing) console.log("  " + m);
}

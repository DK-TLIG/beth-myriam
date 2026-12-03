// Safety net for images that reach the site without going through Sveltia
// (which already resizes and converts uploads in the browser), e.g. files
// committed straight to GitHub.
//
// Runs after every build (`postbuild` in package.json) on the PUBLISHED copy
// in dist/uploads only — the repository is never changed:
//   - larger than 2000 × 2000 px  → scaled down to fit, same format
//   - heavier than 500 KB          → recompressed
// A change is only published if the file gets smaller.
// File names and formats stay the same, because pages link to them by name.
// Animated GIF/WebP/PNG are left alone (resizing keeps only the first frame).
// Every change is listed in the build log, so you can see what slipped past.
//
//   node scripts/optimize-dist-images.mjs [dist]

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const MAX = 2000; // px, same limit as the Sveltia upload transformation
const HEAVY = 500 * 1024; // bytes
const dist = path.resolve(process.argv[2] ?? "dist");
const root = path.join(dist, "uploads");

if (!fs.existsSync(root)) {
  console.log("optimize-images: no dist/uploads, nothing to do");
  process.exit(0);
}

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(jpe?g|png|webp)$/i.test(e.name)) files.push(p);
  }
})(root);

const encode = (img, format) =>
  format === "png"
    ? img.png({ compressionLevel: 9, effort: 10 })
    : format === "webp"
      ? img.webp({ quality: 82 })
      : img.jpeg({ quality: 80, mozjpeg: true });

let changed = 0, saved = 0, failed = 0;
const kb = (n) => `${Math.round(n / 1024)} KB`;

for (const file of files) {
  const rel = path.relative(dist, file);
  try {
    const input = fs.readFileSync(file);
    const meta = await sharp(input, { failOn: "none" }).metadata();
    if ((meta.pages ?? 1) > 1) continue; // animated
    const tooBig = meta.width > MAX || meta.height > MAX;
    const tooHeavy = input.length > HEAVY;
    if (!tooBig && !tooHeavy) continue;

    let img = sharp(input, { failOn: "none" }).rotate(); // apply EXIF orientation, then strip metadata
    if (tooBig) img = img.resize({ width: MAX, height: MAX, fit: "inside", withoutEnlargement: true });
    const out = await encode(img, meta.format === "jpg" ? "jpeg" : meta.format).toBuffer();

    // Only ever publish a smaller file. (Re-encoding an already compressed,
    // slightly oversized JPEG can make it heavier; then the original stays.)
    if (out.length >= input.length) {
      if (tooHeavy) console.log(`optimize-images: ${rel} is ${kb(input.length)} and can't be made smaller without changing its format — re-upload it through Sveltia (it converts to WebP)`);
      continue;
    }
    fs.writeFileSync(file, out);
    const after = await sharp(out).metadata();
    console.log(
      `optimize-images: ${rel}: ${meta.width}×${meta.height} ${kb(input.length)} → ${after.width}×${after.height} ${kb(out.length)}`
    );
    changed++;
    saved += input.length - out.length;
  } catch (e) {
    failed++;
    console.warn(`optimize-images: could not process ${rel}: ${e.message}`);
  }
}

console.log(
  `optimize-images: ${files.length} images checked, ${changed} optimised` +
    (changed ? ` (${kb(saved)} saved)` : "") +
    (failed ? `, ${failed} could not be read` : "")
);

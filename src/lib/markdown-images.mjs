// Sätteri (Astro's Markdown processor) plugin: adds width/height from
// src/data/image-sizes.json, lazy loading and async decoding to <img> tags in
// Markdown, so content images don't shift the layout while loading.
import fs from "node:fs";
import path from "node:path";

const sizesFile = path.resolve(import.meta.dirname, "../data/image-sizes.json");
let sizes;

export const imageAttributes = {
  name: "image-attributes",
  element: {
    filter: ["img"],
    visit(node, ctx) {
      sizes ??= fs.existsSync(sizesFile) ? JSON.parse(fs.readFileSync(sizesFile, "utf8")) : {};
      const p = node.properties ?? {};
      const src = typeof p.src === "string" ? p.src : "";
      const s = sizes[decodeURI(src)];
      if (s && p.width == null) {
        ctx.setProperty(node, "width", s[0]);
        ctx.setProperty(node, "height", s[1]);
      }
      if (p.loading == null) ctx.setProperty(node, "loading", "lazy");
      if (p.decoding == null) ctx.setProperty(node, "decoding", "async");
    },
  },
};

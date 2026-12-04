// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { satteri } from "@astrojs/markdown-satteri";
import { imageAttributes } from "./src/lib/markdown-images.mjs";
import site from "./src/data/site.json" with { type: "json" };
import published from "./src/data/languages.json" with { type: "json" };
import fs from "node:fs/promises";

// Published languages besides English (src/data/languages.json, mirrors src/i18n).
const otherLangs = ["fr", "es", "de"].filter((l) => published[l] === true);

// Moves the per-language not-found pages to /fr/404.html etc. (Cloudflare
// Pages serves the nearest 404.html up the folder tree).
const localized404 = {
  name: "localized-404",
  hooks: {
    "astro:build:done": async ({ dir }) => {
      for (const lang of otherLangs) {
        const from = new URL(`${lang}/404-page/`, dir);
        await fs.copyFile(new URL("index.html", from), new URL(`${lang}/404.html`, dir));
        await fs.rm(from, { recursive: true });
      }
    },
  },
};

// Static output, no adapter: Cloudflare Pages serves dist/ and runs functions/.
export default defineConfig({
  site: site.url,
  trailingSlash: "always",
  // CSS is small (~20 KB a page): inlined so it doesn't block the first paint.
  build: { format: "directory", inlineStylesheets: "always" },
  integrations: [
    localized404,
    sitemap({
      filter: (page) => !/\/(donate-now\/thanks|newsletter-welcome|404-page)\/$/.test(page),
      // Lists each page's other-language versions (hreflang) in the sitemap.
      i18n: { defaultLocale: "en", locales: Object.fromEntries(["en", ...otherLangs].map((l) => [l, l])) },
    }),
  ],
  markdown: {
    processor: satteri({ hastPlugins: [imageAttributes] }),
  },
});

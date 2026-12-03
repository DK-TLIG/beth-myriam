// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { satteri } from "@astrojs/markdown-satteri";
import { imageAttributes } from "./src/lib/markdown-images.mjs";
import site from "./src/data/site.json" with { type: "json" };
import fs from "node:fs/promises";

// Moves the per-language not-found pages to /fr/404.html etc. (Cloudflare
// Pages serves the nearest 404.html up the folder tree).
const localized404 = {
  name: "localized-404",
  hooks: {
    "astro:build:done": async ({ dir }) => {
      for (const lang of ["fr", "es", "de"]) {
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
  build: { format: "directory" },
  integrations: [
    localized404,
    sitemap({
      filter: (page) => !/\/(donate-now\/thanks|newsletter-welcome|404-page)\/$/.test(page),
      // Lists each page's other-language versions (hreflang) in the sitemap.
      i18n: { defaultLocale: "en", locales: { en: "en", fr: "fr", es: "es", de: "de" } },
    }),
  ],
  markdown: {
    processor: satteri({ hastPlugins: [imageAttributes] }),
  },
});

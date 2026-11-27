// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { satteri } from "@astrojs/markdown-satteri";
import { imageAttributes } from "./src/lib/markdown-images.mjs";
import site from "./src/data/site.json" with { type: "json" };

// Static output, no adapter: Cloudflare Pages serves dist/ and runs functions/.
export default defineConfig({
  site: site.url,
  trailingSlash: "always",
  build: { format: "directory" },
  integrations: [
    sitemap({
      filter: (page) => !/\/(donate-now\/thanks|newsletter-welcome)\/$/.test(page),
    }),
  ],
  markdown: {
    processor: satteri({ hastPlugins: [imageAttributes] }),
  },
});

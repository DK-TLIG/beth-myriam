import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

/** Markdown files in a collection folder, translations included. */
const files = (folder: string) =>
  glob({ pattern: "**/*.md", base: `./src/content/${folder}`, generateId: ({ entry }) => entry.replace(/\.md$/, "") });

// Shared fields. `slug` is the URL path segment (pages, posts and locations all
// live at the site root, as they did in WordPress: /<slug>/, and /fr/<slug>/ etc.).
//
// Each collection holds English files at its root and translations in
// fr/, es/, de/ subfolders (written by Sveltia CMS). Entry ids are the file
// path ("tokyo-in-japan", "fr/tokyo-in-japan"); see src/lib/content.ts.
const base = {
  title: z.string(),
  slug: z.string(),
  date: z.coerce.date().optional(),
  excerpt: z.string().optional(),
  description: z.string().optional(), // meta description; falls back to excerpt
  featuredImage: z.string().optional(),
  headerImage: z.string().optional(),
  wpId: z.number().optional(),
  draft: z.boolean().default(false),
};

const posts = defineCollection({
  loader: files("posts"),
  schema: z.object({ ...base, date: z.coerce.date() }),
});

const pages = defineCollection({
  loader: files("pages"),
  schema: z.object(base),
});

export const CONTINENTS = ["Asia", "SouthAmerica", "Africa", "NorthAmerica", "Europe"] as const;

const locations = defineCollection({
  loader: files("locations"),
  schema: z.object({
    ...base,
    cardTitle: z.string(),
    continent: z.enum(CONTINENTS),
    order: z.number().default(999),
    cardImage: z.string().optional(),
    gallery: z.array(z.string()).default([]), // more photos, under the main one
  }),
});

// Rebuilt WordPress pages (mission, about, ...). Each file has its own fields,
// edited in Sveltia under "Main pages"; the page templates read them.
const main = defineCollection({
  loader: files("main"),
  schema: z
    .object({
      title: z.string(),
      heroTitle: z.string().optional(),
      description: z.string().optional(),
      headerImage: z.string().optional(),
    })
    .passthrough(),
});

export const collections = { posts, pages, locations, main };

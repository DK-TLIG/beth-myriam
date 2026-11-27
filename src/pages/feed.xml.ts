// RSS feed of blog posts (old /feed/ redirects here).
import { getCollection } from "astro:content";
import site from "../data/site.json";

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

export async function GET() {
  const posts = (await getCollection("posts", ({ data }: any) => !data.draft)).sort(
    (a: any, b: any) => b.data.date.valueOf() - a.data.date.valueOf()
  );
  const items = posts
    .map((p: any) => {
      const link = new URL(`/${p.data.slug}/`, site.url).href;
      return `<item><title>${esc(p.data.title)}</title><link>${link}</link><guid>${link}</guid><pubDate>${p.data.date.toUTCString()}</pubDate><description>${esc(p.data.excerpt ?? "")}</description></item>`;
    })
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(site.name)}</title><link>${site.url}/</link><description>${esc(site.tagline)}</description><language>en</language>${items}</channel></rss>`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}

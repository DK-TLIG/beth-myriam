import site from "../data/site.json";

// robots.txt with the sitemap location.
export function GET() {
  return new Response(`User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${site.url}/sitemap-index.xml\n`, {
    headers: { "Content-Type": "text/plain" },
  });
}

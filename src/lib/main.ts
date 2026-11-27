import { getEntry, render } from "astro:content";

/** Load a "Main pages" entry (src/content/main/<id>.md) with its rendered body. */
export async function mainPage(id: string) {
  const entry = await getEntry("main", id);
  if (!entry) throw new Error(`src/content/main/${id}.md is missing`);
  const { Content } = await render(entry);
  return { data: entry.data as Record<string, any>, Content, hasBody: Boolean(entry.body?.trim()) };
}

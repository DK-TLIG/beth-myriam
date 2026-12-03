// Language-aware access to the content collections. English entries sit at
// the root of a collection folder, translations in fr/, es/, de/ (ids like
// "fr/tokyo-in-japan"). A missing translation falls back to English.
import { getCollection, getEntry, render } from "astro:content";
import { DEFAULT_LANG, isLang, localizeHtml, merge, type Lang } from "../i18n";

type Coll = "posts" | "pages" | "locations" | "main";

export const entryLang = (e: { id: string }): Lang => {
  const first = e.id.split("/")[0];
  return e.id.includes("/") && isLang(first) ? first : DEFAULT_LANG;
};
const baseId = (e: { id: string }) => e.id.split("/").pop()!;

export interface Localized {
  /** English entry (defines slug, images, order...). */
  en: any;
  /** Data in the requested language, merged over English. */
  data: any;
  /** True when this language has its own version of the entry. */
  translated: boolean;
  /** Rendered body with links pointing into the same language. */
  html: string;
}

async function bodyHtml(entry: any): Promise<string> {
  if (entry.rendered?.html !== undefined) return entry.rendered.html;
  // Fallback for processors that don't pre-render: render to a string.
  const { Content } = await render(entry);
  const { experimental_AstroContainer } = await import("astro/container");
  const c = await experimental_AstroContainer.create();
  return c.renderToString(Content);
}

async function localize(en: any, all: any[], lang: Lang): Promise<Localized> {
  const own = lang === DEFAULT_LANG ? en : all.find((e) => entryLang(e) === lang && baseId(e) === baseId(en));
  const entry = own ?? en;
  return {
    en,
    data: own && own !== en ? merge(en.data, own.data) : en.data,
    translated: Boolean(own),
    html: localizeHtml(await bodyHtml(entry), lang),
  };
}

/** Every (non-draft) English entry of a collection, in the given language. */
export async function entries(coll: Coll, lang: Lang): Promise<Localized[]> {
  const all = await getCollection(coll as any);
  const en = all.filter((e: any) => entryLang(e) === DEFAULT_LANG && !e.data.draft);
  const out = await Promise.all(en.map((e: any) => localize(e, all, lang)));
  return out.filter((x) => !x.data.draft);
}

/** A "Main pages" entry (src/content/main/<id>.md) in the given language. */
export async function mainPage(id: string, lang: Lang) {
  const en = await getEntry("main", id);
  if (!en) throw new Error(`src/content/main/${id}.md is missing`);
  const own = lang === DEFAULT_LANG ? null : await getEntry("main", `${lang}/${id}`);
  const all = own ? [en, own] : [en];
  const l = await localize(en, all, lang);
  return { ...l, hasBody: Boolean(((own ?? en) as any).body?.trim()) };
}

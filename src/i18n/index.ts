// Languages of the site. English is the default and lives at the root
// (/mission/), the others under a prefix (/fr/mission/). Slugs are the same
// in every language.
//
// Translations are stored the way Sveltia CMS writes them (i18n structure
// "multiple_folders", default locale omitted from the path):
//   src/data/home.json            English        src/data/fr/home.json      French
//   src/content/main/mission.md   English        src/content/main/fr/...    French
//   src/content/locations/x.md    English        src/content/locations/fr/x.md
// Anything missing in a language falls back to English.

import published from "../data/languages.json";

/** Every language the site has content for (published or not). */
export const ALL_LOCALES = ["en", "fr", "es", "de"] as const;
export type Lang = (typeof ALL_LOCALES)[number];
export const DEFAULT_LANG: Lang = "en";

/**
 * Published languages: the ones built, listed in the switcher, sitemap and
 * hreflang, and offered by the home-page redirect. Switched on and off in
 * src/data/languages.json (Sveltia → Settings → Published languages); English
 * is always on. An unpublished language keeps its translation files, so it
 * can be switched on again at any time.
 */
export const LOCALES: readonly Lang[] = ALL_LOCALES.filter(
  (l) => l === DEFAULT_LANG || (published as Record<string, boolean>)[l] === true
);

/** Names shown in the language switcher (each in its own language). */
export const LANG_NAMES: Record<Lang, string> = { en: "English", fr: "Français", es: "Español", de: "Deutsch" };
/** Locale for number/date formatting and <html lang>. */
export const INTL: Record<Lang, string> = { en: "en-GB", fr: "fr-FR", es: "es-ES", de: "de-DE" };

export const isLang = (x: unknown): x is Lang => ALL_LOCALES.includes(x as Lang);

/** getStaticPaths entries for a page that exists in every language. */
export const langPaths = () => LOCALES.map((l) => ({ params: { lang: l === DEFAULT_LANG ? undefined : l } }));

/** Language of a page from its URL path ("/fr/mission/" → "fr"). */
export function langFromPath(pathname: string): Lang {
  const first = pathname.split("/")[1];
  return isLang(first) && first !== DEFAULT_LANG ? first : DEFAULT_LANG;
}

/** The path without its language prefix ("/fr/mission/" → "/mission/"). */
export function stripLang(pathname: string): string {
  const l = langFromPath(pathname);
  return l === DEFAULT_LANG ? pathname : pathname.slice(l.length + 1) || "/";
}

/**
 * A site link in the given language: "/contact/" → "/fr/contact/".
 * External links, mailto/tel, anchors, files and API routes are left alone.
 */
export function lp(href: string, lang: Lang): string {
  if (lang === DEFAULT_LANG || !href || !href.startsWith("/") || href.startsWith("//")) return href;
  if (/^\/(uploads|api|fonts|admin|_astro)\//.test(href) || /^\/[^/?#]+\.[a-z0-9]+([?#]|$)/i.test(href)) return href;
  if (isLang(href.split(/[/?#]/)[1])) return href; // already has a language
  return `/${lang}${href}`;
}

/** Rewrites internal links in rendered HTML (Markdown bodies) for a language. */
export function localizeHtml(html: string, lang: Lang): string {
  if (lang === DEFAULT_LANG) return html;
  return html.replace(/(<a\b[^>]*?\bhref=")(\/[^"]*)"/g, (_, pre, href) => `${pre}${lp(href, lang)}"`);
}

// ---------------------------------------------------------------------------
// Settings files (src/data), merged over English so untranslated keys still work
// ---------------------------------------------------------------------------
const files = import.meta.glob<Record<string, any>>(["../data/*.json", "../data/*/*.json"], {
  eager: true,
  import: "default",
});

const isPlain = (x: unknown): x is Record<string, unknown> => Object.prototype.toString.call(x) === "[object Object]";

/** Deep merge: `over` wins; lists are merged item by item; Dates etc. are values. */
export function merge<T>(base: T, over: any): T {
  if (over === undefined || over === null) return base;
  if (Array.isArray(over)) {
    if (!Array.isArray(base)) return over as T;
    return over.map((item, i) => merge((base as any[])[i], item)) as T;
  }
  if (isPlain(over) && isPlain(base)) {
    const out: any = { ...base };
    for (const [k, v] of Object.entries(over)) out[k] = merge((base as any)[k], v);
    return out;
  }
  return over as T;
}

/** A settings file in a language, e.g. data("home", "fr"). */
export function data<T = Record<string, any>>(name: string, lang: Lang): T {
  const en = files[`../data/${name}.json`];
  if (!en) throw new Error(`src/data/${name}.json is missing`);
  return lang === DEFAULT_LANG ? (en as T) : merge(en as T, files[`../data/${lang}/${name}.json`]);
}

// ---------------------------------------------------------------------------
// Interface texts (src/data/ui.json, Sveltia → Settings → Interface texts)
// ---------------------------------------------------------------------------
export type T = (key: string, vars?: Record<string, string | number>) => string;

/** Translator for a language: t("donate.every", { amount: "€18" }). */
export function useT(lang: Lang): T {
  const strings: Record<string, string> = data<any>("ui", lang).strings ?? {};
  return (key, vars) => {
    let s = strings[key];
    if (s === undefined) {
      if (import.meta.env.DEV) console.warn(`[i18n] missing "${key}"`);
      s = key;
    }
    return vars ? s.replace(/\{(\w+)\}/g, (m, v) => (v in vars ? String(vars[v]) : m)) : s;
  };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Tiny Markdown for interface texts: **bold** and [links](/path/) only. */
export function inline(text: string, lang: Lang): string {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => `<a href="${esc(lp(href.replace(/&amp;/g, "&"), lang))}">${label}</a>`);
}

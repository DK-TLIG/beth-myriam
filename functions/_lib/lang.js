// Site languages for the Pages Functions (mirrors src/i18n). Not a route.
// English pages live at the root, the others under /fr/, /es/, /de/.
import enDonate from "../../src/data/donate.json";
import frDonate from "../../src/data/fr/donate.json";
import esDonate from "../../src/data/es/donate.json";
import deDonate from "../../src/data/de/donate.json";
import enUi from "../../src/data/ui.json";
import frUi from "../../src/data/fr/ui.json";
import esUi from "../../src/data/es/ui.json";
import deUi from "../../src/data/de/ui.json";
import published from "../../src/data/languages.json";

// Only published languages (src/data/languages.json); English is always on.
export const LOCALES = ["en", "fr", "es", "de"].filter((l) => l === "en" || published[l] === true);
const DONATE = { en: enDonate, fr: frDonate, es: esDonate, de: deDonate };
const UI = { en: enUi, fr: frUi, es: esUi, de: deUi };

/** The language a form was sent from ("lang" field or ?lang=), else English. */
export function langOf(value) {
  const l = String(value ?? "").toLowerCase();
  return LOCALES.includes(l) ? l : "en";
}

/** A site path in a language: path("/donate-now/", "fr") → "/fr/donate-now/". */
export const path = (p, lang) => (lang === "en" ? p : `/${lang}${p}`);

/** An interface text (src/data/<lang>/ui.json), falling back to English. */
export const ui = (key, lang) => UI[lang]?.strings?.[key] ?? UI.en.strings[key] ?? key;

/** Label of a donation option in a language (matched by position in the English list). */
export function optionLabel(listName, index, lang) {
  return DONATE[lang]?.[listName]?.[index]?.label ?? DONATE.en[listName]?.[index]?.label;
}

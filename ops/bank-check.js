// Reads the bank details out of a published page. Shared by the build scan
// (scripts/check-bank.mjs) and the monitor Worker (ops/mail-heartbeat), so both
// get the same signature. No dependencies: runs in Node and in Workers.

/** Languages in the signature, in this order. Changing it changes the signature. */
export const LANGS = ["en", "fr", "es", "de"];
export const donatePath = (lang) => (lang === "en" ? "/donate-now/" : `/${lang}/donate-now/`);

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? m;
    const code = parseInt(hex ?? dec, hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

/** Visible text of some HTML: one line per block, spaces normalised. */
export function htmlText(html) {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<\/?(?:p|br|h[1-6]|li|ul|ol|div|section|table|tr|td|th|header|footer|main|aside|title|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "");
  return decode(text)
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Splits a page into its bank section and the rest; section is null if missing. */
export function splitPage(html) {
  const m = /<section\b[^>]*\bid="bank-transfer"[^>]*>[\s\S]*?<\/section>/i.exec(html);
  if (!m) return { section: null, rest: html };
  return { section: m[0], rest: html.slice(0, m.index) + "\n" + html.slice(m.index + m[0].length) };
}

/** Text of the bank section, or null. */
export function sectionText(html) {
  const { section } = splitPage(html);
  return section === null ? null : htmlText(section);
}

/**
 * One SHA-256 over the bank sections of all languages.
 * texts: { en: "…", fr: null, … }; null means the language is not published.
 */
export async function signature(texts) {
  const input = LANGS.map((l) => `[${l}]\n${texts[l] ?? "absent"}`).join("\n\n");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// IBAN length per country (SWIFT IBAN registry).
const LENGTHS = Object.fromEntries(
  (
    "AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BI27 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DJ27 DK18 DO28 " +
    "EE20 EG29 ES24 FI18 FK18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HN28 HR21 HU28 IE22 IL23 IQ23 IS26 " +
    "IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 LY25 MC27 MD24 ME22 MK19 MN20 MR27 MT31 MU30 NI28 " +
    "NL18 NO15 OM23 PK24 PL28 PS29 PT25 QA29 RO24 RS22 RU33 SA24 SC31 SD18 SE24 SI19 SK24 SM27 SO23 ST25 " +
    "SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20 YE30"
  )
    .split(" ")
    .map((x) => [x.slice(0, 2), Number(x.slice(2))])
);

export const compact = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "");

/** True for a complete IBAN with the right length and checksum. */
export function validIban(s) {
  const iban = compact(s);
  if (!/^[A-Z]{2}\d{2}/.test(iban) || iban.length !== LENGTHS[iban.slice(0, 2)]) return false;
  let rest = 0;
  for (const c of iban.slice(4) + iban.slice(0, 4)) {
    const v = parseInt(c, 36);
    rest = (rest * (v > 9 ? 100 : 10) + v) % 97;
  }
  return rest === 1;
}

/** Every valid IBAN in a text (htmlText output), without spaces. */
export function findIbans(text) {
  const found = new Set();
  for (const m of text.matchAll(/(?<![a-z0-9])[a-z]{2}[ .-]?\d[ .-]?\d/gi)) {
    const want = LENGTHS[m[0].slice(0, 2).toUpperCase()];
    if (!want) continue;
    const iban = compact(text.slice(m.index, m.index + want * 3)).slice(0, want);
    // Ordinary words can pass the checksum by chance ("de 50 personnes qui se
    // réunissent"); a real account number has at least 8 digits.
    if (validIban(iban) && iban.slice(4).replace(/\D/g, "").length >= 8) found.add(iban);
  }
  return [...found];
}

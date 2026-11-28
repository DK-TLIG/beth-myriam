// Donation currencies, shared by the browser (DonateForm, home page cards)
// and the Pages Functions (donate.js, rates). Plain JS on purpose.
//
// EUR is the base: editors enter every amount in euros. Other currencies are
// converted at the day's rate and rounded to a "nice" number, and Stripe
// charges exactly that amount in that currency.

/** Country/region -> currency. Anything not listed (incl. the eurozone) is EUR. */
export const REGION_CURRENCY = {
  US: "USD", GB: "GBP", AU: "AUD", BR: "BRL", CA: "CAD", CZ: "CZK", DK: "DKK", GL: "DKK", FO: "DKK",
  HK: "HKD", HU: "HUF", IL: "ILS", JP: "JPY", MX: "MXN", NZ: "NZD", NO: "NOK", PL: "PLN", SG: "SGD",
  SE: "SEK", CH: "CHF", LI: "CHF", TW: "TWD", IN: "INR", CW: "ANG", SX: "ANG", AR: "ARS", CN: "CNY",
  RO: "RON", LB: "LBP", TR: "TRY",
};

/** Stripe zero-decimal currencies among ours (amount is sent in whole units). */
const ZERO_DECIMAL = new Set(["JPY"]);

/** Round to a pleasant whole number: 134.3 -> 135, 402.8 -> 400, 19.6 -> 20. */
export function niceRound(v) {
  if (!(v > 0)) return 0;
  const m = 10 ** Math.floor(Math.log10(v));
  const step = Math.max(1, v / m < 3 ? m / 20 : m / 10);
  return Math.max(1, Math.round(v / step) * step);
}

/** A euro amount in `code`, rounded nicely (EUR is returned unchanged). */
export function convert(eur, code, rates) {
  if (code === "EUR") return eur;
  const r = rates?.[code];
  return r ? niceRound(eur * r) : NaN;
}

/** "135 kr.", "€18", "£15", "¥2,850" in the given (or browser) locale. */
export function format(n, code, locale) {
  const whole = Number.isInteger(n);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(n);
}

/** Amount in Stripe's smallest unit. Non-EUR is always charged in whole units. */
export function toMinorUnits(amount, code) {
  if (code === "EUR") return Math.round(amount * 100);
  const whole = Math.round(amount);
  return ZERO_DECIMAL.has(code) ? whole : whole * 100;
}

// ---------------------------------------------------------------------------
// Browser only
// ---------------------------------------------------------------------------
const KEY = "bm-currency";

/** The donor's saved choice, else a guess from the browser languages. */
export function pickCurrency(allowed) {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && allowed.includes(saved)) return saved;
  } catch {}
  for (const tag of navigator.languages ?? [navigator.language]) {
    try {
      const loc = new Intl.Locale(tag);
      const region = loc.region ?? loc.maximize().region; // "da" -> DK, "en" -> US
      const code = REGION_CURRENCY[region] ?? "EUR";
      if (allowed.includes(code)) return code;
      if (loc.region) return "EUR"; // explicit region we don't support: euros
    } catch {}
  }
  return "EUR";
}

export function saveCurrency(code) {
  try {
    localStorage.setItem(KEY, code);
  } catch {}
}

let ratesPromise;
/** { date, rates } from /api/rates, or null (then everything stays in EUR). */
export function loadRates() {
  ratesPromise ??= fetch("/api/rates")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return ratesPromise;
}

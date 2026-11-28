// EUR exchange rates for the donation currencies. Not a route.
//
// Live rates from open.er-api.com (free, no key, updated daily), cached for
// 12 hours. If the feed doesn't respond, getRates() returns null and the
// form falls back to EUR only.
//
// Each live rate is checked against a reference snapshot
// (src/data/fx-reference.json). A currency whose rate moved implausibly far
// is left out (EUR only for those donors), so a broken or tampered feed
// can't produce absurd amounts. The snapshot is never used to charge.
import reference from "../../src/data/fx-reference.json";
import settings from "../../src/data/donate.json";

const SOURCE = "https://open.er-api.com/v6/latest/EUR";
const TTL = 12 * 3600; // seconds
const MAX_DRIFT = 1.25; // vs. reference snapshot
const VOLATILE = { ARS: 3, LBP: 3, TRY: 2 }; // currencies that move fast

let memo; // { at, value } per isolate

/** Currencies offered on the form (from Sveltia), always including EUR. */
export function allowedCurrencies() {
  const list = (settings.currencies ?? []).map((c) => String(c).trim().toUpperCase());
  return ["EUR", ...new Set(list.filter((c) => c !== "EUR" && reference.rates[c]))];
}

function sane(live) {
  const rates = { EUR: 1 };
  for (const code of allowedCurrencies()) {
    const ref = reference.rates[code];
    const r = Number(live?.[code]);
    const max = VOLATILE[code] ?? MAX_DRIFT;
    if (r > 0 && r / ref < max && ref / r < max) rates[code] = r;
    else if (code !== "EUR") console.warn(`Exchange rate for ${code} looks wrong (${r}); not offered`);
  }
  return rates;
}

/** { date, rates } or null when the feed is unavailable — never throws. */
export async function getRates() {
  if (memo && Date.now() - memo.at < TTL * 1000) return memo.value;
  try {
    const res = await fetch(SOURCE, {
      cf: { cacheTtl: TTL, cacheEverything: true },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.result !== "success") throw new Error("bad response");
    const date = new Date((data.time_last_update_unix ?? 0) * 1000).toISOString().slice(0, 10);
    const value = { date, rates: sane(data.rates) };
    memo = { at: Date.now(), value };
    return value;
  } catch (e) {
    console.error("Exchange rates unavailable, EUR only:", e.message);
    return null;
  }
}

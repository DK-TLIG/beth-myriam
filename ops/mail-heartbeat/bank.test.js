// node --test ops/mail-heartbeat/   (npm run test:bank)
import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "./src/bank.js";
import { findIbans, validIban } from "../bank-check.js";

const ORIGIN = "https://example.org";
const EUR = "CH58 0078 8000 0504 7217 8";
const CHF = "CH85 0078 8000 0504 7217 7";
const FOREIGN = "DE89 3704 0044 0532 0130 00"; // the standard example IBAN
const page = `<html><head><script type="module" src="/_astro/a.js"></script></head><body>
<form action="/api/donate" method="post"><button>Donate</button></form>
<section class="bank" id="bank-transfer"><h2>Bank</h2><p>Holder <strong>Fondation</strong></p>
<h3>EUR</h3><p>IBAN: <strong>${EUR}</strong></p><h3>CHF</h3><p>IBAN: <strong>${CHF}</strong></p></section>
<p>Footer</p></body></html>`;

const site = (pages) => async (url) => {
  const p = pages[new URL(url).pathname];
  return typeof p === "number" ? new Response("", { status: p }) : p ? new Response(p) : new Response("", { status: 404 });
};
const run = (pages, approved) => inspect(ORIGIN, approved, site(pages));
const good = (await run({ "/donate-now/": page })).found;

test("unchanged page passes, also with other markup and spacing", async () => {
  assert.equal((await run({ "/donate-now/": page }, good)).ok, true);
  const restyled = page.replace("<h2>", '<h2 class="x">').replace("<p>Holder", "\n  <p>  Holder").replace("Footer", "New footer");
  assert.equal((await run({ "/donate-now/": restyled }, good)).ok, true);
});

const tampered = {
  "one digit changed": page.replace("7217 8", "7217 6"),
  "accounts swapped": page.replace(EUR, "X").replace(CHF, EUR).replace("X", CHF),
  "holder changed": page.replace("Fondation", "Someone"),
  "note added": page.replace("</section>", "<p>New account, write to us</p></section>"),
  "section removed": page.replace('id="bank-transfer"', ""),
  "IBAN elsewhere": page.replace("Footer", `Use ${FOREIGN}`),
  "external script": page.replace("</body>", '<script src="https://evil.example/x.js"></script></body>'),
  "form posts elsewhere": page.replace("/api/donate", "https://evil.example/pay"),
  "page redirects": page.replace("<head>", '<head><meta http-equiv="refresh" content="0;url=https://evil.example">'),
};
for (const [name, html] of Object.entries(tampered)) {
  test(`alarm: ${name}`, async () => {
    const r = await run({ "/donate-now/": html }, good);
    assert.equal(r.ok, false);
    assert.ok(r.wrong.length);
  });
}

test("alarm: language published without a new signature, or no signature set", async () => {
  assert.ok((await run({ "/donate-now/": page, "/fr/donate-now/": page }, good)).wrong.length);
  assert.ok((await run({ "/donate-now/": page })).wrong.length);
});

test("an outage is a failed check, not a forgery", async () => {
  for (const status of [500, 404, 302]) {
    const r = await run({ "/donate-now/": status }, good);
    assert.equal(r.ok, false);
    assert.equal(r.wrong.length, 0);
  }
});

test("IBANs are found with or without spaces, and typos are not valid", () => {
  assert.deepEqual(findIbans(`a ${FOREIGN}, b ${EUR.replaceAll(" ", "")}. c`), ["DE89370400440532013000", "CH5800788000050472178"]);
  assert.deepEqual(findIbans("plus de 50 personnes qui se réunissent chaque semaine"), []);
  assert.equal(validIban(EUR.replace("7217 8", "7217 6")), false);
});

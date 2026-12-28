// Checks the bank details in the built site, before it is published.
//
// Runs first after every build (`postbuild`). The build fails, and the
// published site stays as it was, when
//   - an IBAN in src/data/bank.json is mistyped (length or checksum), or a
//     Swiss account number doesn't match its IBAN;
//   - any page shows an IBAN that is not in src/data/bank.json.
// It also prints the signature of the bank details, which the monitor Worker
// compares with the live site (ops/mail-heartbeat/README.md).
//
//   node scripts/check-bank.mjs [dist]

import fs from "node:fs";
import path from "node:path";
import { LANGS, compact, donatePath, findIbans, htmlText, sectionText, signature, validIban } from "../ops/bank-check.js";

const dist = path.resolve(process.argv[2] ?? "dist");
const bank = JSON.parse(fs.readFileSync(new URL("../src/data/bank.json", import.meta.url), "utf8"));
const problems = [];

const allowed = new Set();
for (const { currency, iban, number } of bank.accounts ?? []) {
  const c = compact(iban);
  allowed.add(c);
  if (!validIban(c)) problems.push(`Bank accounts, ${currency}: "${iban}" is not a valid IBAN. Check for a typing mistake.`);
  else if (/^(CH|LI)/.test(c) && !c.endsWith(compact(number))) {
    problems.push(`Bank accounts, ${currency}: account number "${number}" doesn't match IBAN "${iban}".`);
  }
}
if (!allowed.size) problems.push("Bank accounts: no accounts in src/data/bank.json.");

let pages = 0;
for (const name of fs.readdirSync(dist, { recursive: true })) {
  if (!/\.(html|xml)$/.test(name)) continue;
  pages++;
  for (const iban of findIbans(htmlText(fs.readFileSync(path.join(dist, name), "utf8")))) {
    if (!allowed.has(iban)) problems.push(`${name}: shows IBAN ${iban}, which is not under Settings → Bank accounts.`);
  }
}

const texts = {};
for (const lang of LANGS) {
  const file = path.join(dist, donatePath(lang), "index.html");
  if (!fs.existsSync(file)) texts[lang] = null;
  else if ((texts[lang] = sectionText(fs.readFileSync(file, "utf8"))) === null) problems.push(`${donatePath(lang)}: no bank section.`);
}
if (texts.en === null && !problems.length) problems.push("/donate-now/ is missing.");

if (problems.length) {
  console.error(`check-bank: stopped the build.\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`check-bank: ${pages} pages checked, ${allowed.size} accounts. Signature: ${await signature(texts)}`);

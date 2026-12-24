// pnpm catalog:search: asks Wikidata (CC0) for each name no source confirms yet, by its exact label, into data.local/catalog (docs/f2.md, "The catalog").
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isConfirmed } from "./inputs.mjs";
import { AGENT, LABELS } from "./sources.mjs";

const BATCH = 60;
const LANGUAGES = ["en", "es", "mul", "de", "pt"];
const { makes, models } = JSON.parse(
  readFileSync("prisma/catalog/catalog.json", "utf8"),
);
const nameOf = new Map(makes.map((m) => [m.id, m.name]));
const names = models
  .filter((m) => !isConfirmed(m))
  .map((m) => `${nameOf.get(m.make)} ${m.name}`);
mkdirSync(LABELS, { recursive: true });
for (let i = 0; i < names.length; i += BATCH) {
  const batch = names.slice(i, i + BATCH);
  // Each batch keeps its answer: a name an earlier one confirmed is not asked again, and must not be lost.
  const key = createHash("sha256").update(batch.join("|")).digest("hex");
  const path = `${LABELS}/${key.slice(0, 12)}.json`;
  if (existsSync(path)) continue;
  const values = batch
    .flatMap((n) => LANGUAGES.map((l) => `${JSON.stringify(n)}@${l}`))
    .join(" ");
  const query = `SELECT DISTINCT ?label ?about WHERE {
  VALUES ?label { ${values} }
  ?item (rdfs:label|skos:altLabel) ?label .
  OPTIONAL { ?item schema:description ?about FILTER(LANG(?about) = "en") }
}`;
  const res = await fetch("https://query.wikidata.org/sparql?format=json", {
    method: "POST",
    headers: {
      "User-Agent": AGENT,
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`${res.status} at name ${i}`);
  writeFileSync(path, await res.text());
  await new Promise((r) => setTimeout(r, 2000));
}
console.log(`${names.length} names asked, in ${LABELS}.`);

// pnpm catalog:fetch: the raw downloads the catalog's build reads, into data.local/catalog (gitignored); data only, never run.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { RAW, readCurated, readSeed } from "./inputs.mjs";
import { AGENT, ALSO, VPIC_TYPES, WIKIDATA_CLASSES } from "./sources.mjs";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, accept = "application/json") {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      headers: { "User-Agent": AGENT, Accept: accept },
    });
    if (res.ok) return res.text();
    const wait = Number(res.headers.get("retry-after")) || 10 * attempt;
    if (attempt === 4 || ![429, 500, 502, 503, 504].includes(res.status))
      throw new Error(`${res.status} from ${url}`);
    await pause(wait * 1000);
  }
}
const save = (path, body) => {
  mkdirSync(path.slice(0, path.lastIndexOf("/")), { recursive: true });
  writeFileSync(path, body);
};
const again = process.argv.includes("--again");

// Wikidata (CC0): the model items under each body type, with their maker.
const sparql = (cls) => `SELECT DISTINCT ?model ?en ?es ?makerEn WHERE {
  ?model wdt:P279 wd:${cls} .
  ?model (wdt:P1716|wdt:P176) ?maker .
  OPTIONAL { ?model rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?model rdfs:label ?es FILTER(LANG(?es) = "es") }
  OPTIONAL { ?maker rdfs:label ?makerEn FILTER(LANG(?makerEn) = "en") }
}`;
for (const cls of Object.keys(WIKIDATA_CLASSES)) {
  const path = `${RAW}/wikidata/${cls}.json`;
  if (existsSync(path) && !again) continue;
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql(cls))}`;
  save(path, await get(url, "application/sparql-results+json"));
  console.log(`wikidata ${cls}`);
  await pause(2000);
}

// vPIC (U.S. Government): each make's vehicle types, then its models of each type.
const { additions } = readCurated();
const makes = [
  ...readSeed().makes.map((m) => m.name),
  ...Object.values(additions.makes).map((m) => m.name),
];
const vpic = "https://vpic.nhtsa.dot.gov/api/vehicles";
for (const name of makes) {
  const dir = `${RAW}/vpic/${encodeURIComponent(name.toLowerCase())}`;
  const typesPath = `${dir}/types.json`;
  if (!existsSync(typesPath) || again) {
    save(
      typesPath,
      await get(
        `${vpic}/GetVehicleTypesForMake/${encodeURIComponent(name)}?format=json`,
      ),
    );
    await pause(400);
  }
  const types = JSON.parse(readFileSync(typesPath, "utf8")).Results ?? [];
  for (const t of new Set(types.map((r) => r.VehicleTypeName))) {
    if (!VPIC_TYPES[t]) continue;
    const path = `${dir}/${encodeURIComponent(t.toLowerCase())}.json`;
    if (existsSync(path) && !again) continue;
    save(
      path,
      await get(
        `${vpic}/GetModelsForMakeYear/make/${encodeURIComponent(name)}/vehicletype/${encodeURIComponent(t)}?format=json`,
      ),
    );
    await pause(400);
  }
  console.log(`vpic ${name}`);
}
// Every model each source names for a make, whatever its class, to confirm the names (F2-L).
const slug = (s) => encodeURIComponent(s.toLowerCase());
const wikidataNames = async () => {
  const suffixes = [
    "",
    " Motors",
    " Motor",
    " Motor Company",
    " Motorcycles",
    " Auto",
    " Automobile",
    " Group",
    " Trucks",
    " Inc.",
    " MotoCorp",
  ];
  const more = Object.values(ALSO).flatMap((a) => a.wikidata ?? []);
  for (const name of [...makes, ...more]) {
    const path = `${RAW}/wikidata/makers/${slug(name)}.json`;
    if (existsSync(path) && !again) continue;
    const values = suffixes
      .flatMap((x) => ["en", "es", "mul"].map((l) => `"${name}${x}"@${l}`))
      .join(" ");
    const query = `SELECT DISTINCT ?model ?label WHERE {
  VALUES ?name { ${values} }
  ?maker (rdfs:label|skos:altLabel) ?name .
  ?model (wdt:P1716|wdt:P176) ?maker .
  ?model (rdfs:label|skos:altLabel) ?label .
  FILTER(LANG(?label) IN ("en", "es", "pt", "de", "fr", "it", "mul"))
}`;
    save(
      path,
      await get(
        `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`,
        "application/sparql-results+json",
      ),
    );
    await pause(1000);
  }
  console.log("wikidata: the makers' models");
};
const vpicNames = async () => {
  const more = Object.values(ALSO).flatMap((a) => a.vpic ?? []);
  for (const name of [...makes, ...more]) {
    const path = `${RAW}/vpic/${slug(name)}/all-models.json`;
    if (existsSync(path) && !again) continue;
    save(
      path,
      await get(
        `${vpic}/GetModelsForMake/${encodeURIComponent(name)}?format=json`,
      ),
    );
    await pause(400);
  }
  console.log("vpic: the makes' models");
};
await Promise.all([wikidataNames(), vpicNames()]);
console.log(`Raw downloads in ${RAW}.`);

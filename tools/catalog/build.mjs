// pnpm catalog:build: prisma/catalog/catalog.json from F2-B's seed, the curated files and the raw downloads (docs/f2.md, "The catalog").
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { applyFiles } from "./decisions.mjs";
import {
  RAW,
  confirms,
  fold,
  modelId,
  readCurated,
  readSeed,
  vehicleTypes,
} from "./inputs.mjs";
import { ALSO, LABELS, VPIC_TYPES, WIKIDATA_CLASSES } from "./sources.mjs";

const OUT = "prisma/catalog/catalog.json";
const HISTORY = "prisma/catalog/versions.txt";
const REPORT = `${RAW}/report.md`;
const TYPES = vehicleTypes();
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const problems = [];

if (!existsSync(`${RAW}/wikidata`) || !existsSync(`${RAW}/vpic`)) {
  console.error(`No raw downloads in ${RAW}: run pnpm catalog:fetch first.`);
  process.exit(1);
}

const seed = readSeed();
const { types: curated, additions, decisions } = readCurated();

let makes = new Map(seed.makes.map((m) => [m.id, { id: m.id, name: m.name }]));
for (const [id, m] of Object.entries(additions.makes)) {
  if (makes.has(id))
    problems.push(`additions: make ${id} is already in the seed`);
  makes.set(id, { id, name: m.name });
}

const models = seed.models.map((m) => {
  const types = curated.models[m.make]?.[m.name] ?? curated.byKind[m.kind];
  if (!types) problems.push(`${m.id}: no type; name it in curated/types.json`);
  return {
    id: m.id,
    make: m.make,
    name: m.name,
    types: types ?? [],
    from: ["f2-b"],
  };
});
for (const [make, named] of Object.entries(curated.models))
  for (const name of Object.keys(named))
    if (!seed.models.some((m) => m.make === make && m.name === name))
      problems.push(`curated/types.json: ${make} «${name}» is no seed model`);
for (const [make, named] of Object.entries(additions.models)) {
  if (!makes.has(make)) problems.push(`additions: no make ${make}`);
  for (const [name, a] of Object.entries(named))
    models.push({
      id: modelId(make, name),
      make,
      name,
      types: a.types,
      from: [a.from ?? "curated"],
    });
}
// A merged or removed model leaves the dataset; the load repoints a merged one's vehicles.
let merges = additions.merges ?? { models: {} };
const gone = new Set([
  ...Object.keys(merges.models),
  ...(additions.removed ?? []),
]);
for (const id of gone)
  if (!models.some((m) => m.id === id))
    problems.push(`additions: ${id} to merge or remove is no model`);
// Then what Administración decided over them.
const applied = applyFiles(
  {
    makes: [...makes.values()],
    models: models.filter((m) => !gone.has(m.id)),
    merges,
    removed: additions.removed,
  },
  decisions,
);
problems.push(...applied.problems);
models.splice(0, models.length, ...applied.models);
makes = new Map(applied.makes.map((m) => [m.id, m]));
merges = applied.merges;
const { removed, decided } = applied;

// One spelling: no make or model twice, whatever its case, accents or signs.
const byFold = new Map();
for (const m of makes.values()) {
  if (!SLUG.test(m.id)) problems.push(`make id ${m.id} is no slug`);
  if (m.name !== m.name.trim() || !m.name || m.name.length > 60)
    problems.push(`make «${m.name}»: 1 to 60, no space at its edges`);
  const k = fold(m.name);
  if (byFold.has(k))
    problems.push(`make «${m.name}» twice (${byFold.get(k)}, ${m.id})`);
  byFold.set(k, m.id);
}
const ids = new Set();
const names = new Map();
for (const m of models) {
  // One added in Administración has the id the database gave it (app.catalog_entry_decide).
  const own = m.from.includes("review") || m.id.startsWith(`${m.make}-`);
  if (!SLUG.test(m.id) || !own)
    problems.push(`model id ${m.id} is no slug of its make`);
  if (ids.has(m.id)) problems.push(`model ${m.id} twice`);
  ids.add(m.id);
  if (m.name !== m.name.trim() || !m.name || m.name.length > 60)
    problems.push(`model «${m.name}»: 1 to 60, no space at its edges`);
  const k = `${m.make}|${fold(m.name)}`;
  if (names.has(k))
    problems.push(
      `model «${m.name}» twice in ${m.make} (${names.get(k)}, ${m.id})`,
    );
  names.set(k, m.id);
  const bad = m.types.filter((t) => !TYPES.includes(t));
  if (!m.types.length || bad.length)
    problems.push(`model ${m.id}: types ${JSON.stringify(m.types)}`);
  m.types = TYPES.filter((t) => m.types.includes(t));
}
for (const to of Object.values(merges.models))
  if (!ids.has(to)) problems.push(`merge: ${to} is not in the catalog`);
// A make is offered for a type through its models: one with none would be offered for nothing.
for (const m of makes.values())
  if (!models.some((d) => d.make === m.id))
    problems.push(`make ${m.id} has no model`);
for (const id of Object.keys(curated.reviewed ?? {}))
  if (!ids.has(id))
    problems.push(`curated/types.json: reviewed ${id} is no model`);

// Each source that names a model confirms it; one whose class none of its types fits is a disagreement to review.
const evidence = new Map();
const note = (model, source, types) => {
  const e = evidence.get(model.id) ?? {};
  e[source] ??= new Set();
  for (const t of types) e[source].add(t);
  evidence.set(model.id, e);
};
// Wikidata labels a model «Toyota Hilux» or «Hilux», and its maker as a company («Ford Motor Company»).
const words = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const startsWith = (long, short) =>
  short.length && short.every((w, i) => long[i] === w);
const byLabel = new Map();
const byMakerLabel = new Map();
for (const m of models) {
  byLabel.set(fold(makes.get(m.make)?.name ?? "") + fold(m.name), m);
  byMakerLabel.set(`${m.make}|${fold(m.name)}`, m);
}
const makerMakes = new Map();
const makesOf = (maker) => {
  if (!makerMakes.has(maker))
    makerMakes.set(
      maker,
      [...makes.values()].filter((m) =>
        startsWith(words(maker), words(m.name)),
      ),
    );
  return makerMakes.get(maker);
};

for (const file of readdirSync(`${RAW}/wikidata`)) {
  const cls = file.replace(/\.json$/, "");
  const types = WIKIDATA_CLASSES[cls];
  if (!types) continue;
  const rows = JSON.parse(readFileSync(`${RAW}/wikidata/${file}`, "utf8"))
    .results.bindings;
  for (const r of rows) {
    const labels = [r.en?.value, r.es?.value].filter(Boolean).map(fold);
    const found = new Set(labels.map((l) => byLabel.get(l)).filter(Boolean));
    for (const make of makesOf(r.makerEn?.value ?? ""))
      for (const l of labels) {
        const m = byMakerLabel.get(`${make.id}|${l}`);
        if (m) found.add(m);
      }
    for (const m of found) note(m, "wikidata", types);
  }
}
for (const make of makes.values()) {
  const dir = `${RAW}/vpic/${encodeURIComponent(make.name.toLowerCase())}`;
  if (!existsSync(dir)) continue;
  for (const file of readdirSync(dir)) {
    const type = decodeURIComponent(file.replace(/\.json$/, ""));
    const ours = Object.entries(VPIC_TYPES).find(
      ([k]) => k.toLowerCase() === type,
    )?.[1];
    if (!ours) continue;
    const rows =
      JSON.parse(readFileSync(`${dir}/${file}`, "utf8")).Results ?? [];
    for (const r of rows) {
      const m = byMakerLabel.get(`${make.id}|${fold(String(r.Model_Name))}`);
      if (m) note(m, "vpic", ours);
    }
  }
}

// Each name again, against every model a source has for the make and the exact names Wikidata knows, whatever the class (F2-L).
const read = (path) =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
const VEHICLE =
  /motor|scooter|moped|\bcars?\b|auto|vehicle|truck|lorry|\bbus|coach|tractor|pickup|\bvan\b|suv|sedan|hatchback|excavator|loader|bulldozer|grader|machine|quad|atv|bike|crossover|fastback|coup[eé]|wagon|\bmpv\b/i;
const labels = (existsSync(LABELS) ? readdirSync(LABELS) : [])
  .flatMap((f) => read(`${LABELS}/${f}`).results.bindings)
  .filter((r) => !r.about || VEHICLE.test(r.about.value))
  .map((r) => ({ label: r.label.value, key: fold(r.label.value) }));
for (const make of makes.values()) {
  const also = ALSO[make.id] ?? {};
  const file = (name) => encodeURIComponent(name.toLowerCase());
  const named = {
    vpic: [make.name, ...(also.vpic ?? [])].flatMap((name) =>
      (read(`${RAW}/vpic/${file(name)}/all-models.json`)?.Results ?? [])
        .filter((r) =>
          name === make.name
            ? fold(r.Make_Name) === fold(name)
            : fold(r.Make_Name).startsWith(fold(name)),
        )
        .map((r) => String(r.Model_Name)),
    ),
    wikidata: [make.name, ...(also.wikidata ?? [])].flatMap((name) =>
      (
        read(`${RAW}/wikidata/makers/${file(name)}.json`)?.results.bindings ??
        []
      ).map((r) => r.label.value),
    ),
  };
  // Of the labels known by name alone, only its own: «Avatr 07» says nothing of Ora's 07.
  const mine = [make.name, ...(also.wikidata ?? [])].map(fold);
  named.wikidata.push(
    ...labels
      .filter(({ key }) => mine.some((k) => key.startsWith(k)))
      .map(({ label }) => label),
  );
  for (const m of models.filter((x) => x.make === make.id)) {
    if (confirms(make.name, m.name, named.vpic)) note(m, "vpic", []);
    if (confirms(make.name, m.name, named.wikidata)) note(m, "wikidata", []);
  }
}

const disagreements = [];
for (const m of models) {
  const e = evidence.get(m.id) ?? {};
  for (const source of ["wikidata", "vpic"]) {
    if (!e[source]) continue;
    if (!m.from.includes(source)) m.from.push(source);
    if (
      e[source].size &&
      !m.types.some((t) => e[source].has(t)) &&
      !curated.reviewed?.[m.id]
    )
      disagreements.push(`${m.id} [${m.types}] ${source}: ${[...e[source]]}`);
  }
}

if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(
    `catalog:build: ${problems.length} problem(s); nothing was written.`,
  );
  process.exit(1);
}

// One line per row, so a change reads as its own lines; the version is the content's own hash.
const sortedMakes = [...makes.values()].sort((a, b) =>
  a.id.localeCompare(b.id),
);
const sortedModels = models.sort((a, b) => a.id.localeCompare(b.id));
const body = {
  makes: sortedMakes,
  models: sortedModels,
  merges,
  removed,
  decided,
};
const version = createHash("sha256")
  .update(JSON.stringify(body))
  .digest("hex")
  .slice(0, 12);
const rows = (list) => list.map((x) => `    ${JSON.stringify(x)}`).join(",\n");
// Every version it had, so the deploy loads only over one this checkout knows (tools/db/catalog-loader.mjs).
const history = readFileSync(HISTORY, "utf8").split("\n").filter(Boolean);
if (history.at(-1) !== version)
  writeFileSync(HISTORY, [...history, version, ""].join("\n"));
writeFileSync(
  OUT,
  `{\n  "version": "${version}",\n  "makes": [\n${rows(sortedMakes)}\n  ],\n  "models": [\n${rows(sortedModels)}\n  ],\n  "merges": ${JSON.stringify(merges)},\n  "removed": ${JSON.stringify(removed)},\n  "decided": ${JSON.stringify(decided)}\n}\n`,
);

const count = TYPES.map((t) => {
  const of = sortedModels.filter((m) => m.types.includes(t));
  return `| ${t} | ${new Set(of.map((m) => m.make)).size} | ${of.length} |`;
});
const confirmed = (s) => sortedModels.filter((m) => m.from.includes(s)).length;
writeFileSync(
  REPORT,
  [
    `# Catalog ${version}`,
    "",
    `${sortedMakes.length} makes, ${sortedModels.length} models; confirmed by Wikidata ${confirmed("wikidata")}, by vPIC ${confirmed("vpic")}.`,
    "",
    "| type | makes | models |",
    "| --- | --- | --- |",
    ...count,
    "",
    `## Disagreements to review (${disagreements.length}; ${Object.keys(curated.reviewed ?? {}).length} reviewed in curated/types.json)`,
    "",
    ...disagreements.map((d) => `- ${d}`),
    "",
  ].join("\n"),
);
console.log(
  `catalog:build: ${version}, ${sortedMakes.length} makes, ${sortedModels.length} models (${disagreements.length} disagreements in ${REPORT}).`,
);

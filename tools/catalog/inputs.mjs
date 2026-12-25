// The catalog's inputs in the repository: F2-B's seed, the curated types and additions (docs/f2.md, "The catalog").
import { readFileSync, readdirSync } from "node:fs";

const SEED = "prisma/migrations/20261210110000_vehicle_catalog/migration.sql";
export const RAW = "data.local/catalog";

/** The vehicle types, as the database's enum lists them. */
export function vehicleTypes() {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const body = schema.match(/enum VehicleType \{([^}]*)\}/)?.[1] ?? "";
  return body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[a-z_]+$/.test(l));
}

// One SQL string literal, its doubled quotes undone.
const text = String.raw`'((?:[^']|'')*)'`;
const unquote = (s) => s.replaceAll("''", "'");

/** F2-B's makes and models, as its migration inserted them. */
export function readSeed() {
  const sql = readFileSync(SEED, "utf8");
  const makes = [
    ...sql.matchAll(
      new RegExp(
        String.raw`\(${text}, ${text}, (true|false), (true|false)\)`,
        "g",
      ),
    ),
  ].map((m) => ({ id: m[1], name: unquote(m[2]) }));
  const models = [
    ...sql.matchAll(
      new RegExp(String.raw`\(${text}, ${text}, ${text}, ${text}\)`, "g"),
    ),
  ].map((m) => ({ id: m[1], make: m[2], name: unquote(m[3]), kind: m[4] }));
  return { makes, models };
}

const json = (path) => JSON.parse(readFileSync(path, "utf8"));

const DECISIONS = "tools/catalog/curated/decisions";
/** The curated types of the seed's models, the makes and models added since, and what Administración decided. */
export function readCurated() {
  return {
    decisions: readdirSync(DECISIONS)
      .filter((f) => f.endsWith(".json"))
      .map((f) => json(`${DECISIONS}/${f}`)),
    types: json("tools/catalog/curated/types.json"),
    additions: json("tools/catalog/curated/additions.json"),
  };
}

/** A name in lower-case ASCII with hyphens: a make's id. */
export const slug = (name) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
/** A model's id: its make's, a hyphen, and its name the same way. */
export const modelId = (make, name) => `${make}-${slug(name)}`;

/** Whether a second source names a model. @param {{ from: string[] }} m */
export const isConfirmed = (m) =>
  m.from.some((s) => ["wikidata", "vpic"].includes(s));

/** As the app compares names (src/lib/vehicle-form.ts, fold). */
export const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// Mercedes-Benz and BMW go by their Spanish class names here («Clase C», «Serie 3»).
const spellings = (name) => {
  const [, kind, which] = /^(Clase|Serie) (\w+)$/.exec(name) ?? [];
  if (kind === "Clase")
    return [name, `${which}-Class`, `Class ${which}`, `${which}-Klasse`];
  if (kind === "Serie") return [name, `${which} Series`, `Series ${which}`];
  return [name];
};
const digit = (c) => /[0-9]/.test(c);

const words = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Whether a source's names for a make hold this model: the same name, with the make's or not; one that goes on where letters turn to digits («XR250» in «XR250R»); or its words inside a longer one («R3» in «YZF-R3»). @param {string} make @param {string} model @param {string[]} named */
export function confirms(make, model, named) {
  const own = fold(make);
  const theirs = named.flatMap((n) => {
    const f = fold(n);
    return f.startsWith(own) ? [f, f.slice(own.length)] : [f];
  });
  const inside = named.map((n) => ` ${words(n).join(" ")} `);
  return spellings(model).some((name) => {
    const m = fold(name);
    if (m.length < 2) return theirs.includes(m);
    const whole = ` ${words(name).join(" ")} `;
    return (
      inside.some((n) => n.includes(whole)) ||
      theirs.some(
        (n) =>
          n === m ||
          (n.startsWith(m) &&
            digit(m.at(-1) ?? "") !== digit(n[m.length] ?? "")),
      )
    );
  });
}

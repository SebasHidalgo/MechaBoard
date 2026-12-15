// The catalog's inputs in the repository: F2-B's seed, the curated types and additions (docs/f2.md, "The catalog").
import { readFileSync } from "node:fs";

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

/** The curated types of the seed's models, and the makes and models added since. */
export function readCurated() {
  return {
    types: json("tools/catalog/curated/types.json"),
    additions: json("tools/catalog/curated/additions.json"),
  };
}

/** A model's id: its make's, a hyphen, and its name in lower-case ASCII with hyphens. */
export const modelId = (make, name) =>
  `${make}-${name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;

/** As the app compares names (src/lib/vehicle-form.ts, fold). */
export const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

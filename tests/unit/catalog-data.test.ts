import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VEHICLE_TYPES } from "@/lib/customers";
import { fold } from "../../tools/catalog/inputs.mjs";
import { loadsOver } from "../../tools/db/catalog-loader.mjs";

// The catalog's dataset as the deploy loads it (docs/f2.md, "The catalog"): clean, built, and asked for in small parts.

type Model = {
  id: string;
  make: string;
  name: string;
  types: string[];
  from: string[];
};
const file = JSON.parse(
  readFileSync("prisma/catalog/catalog.json", "utf8"),
) as {
  version: string;
  makes: { id: string; name: string }[];
  models: Model[];
  merges: { models: Record<string, string>; byHand: string[] };
  removed: { makes: string[]; models: string[] };
  decided: string[];
};
const { makes, models, merges, removed, decided } = file;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// `review`: Administración added it.
const SOURCES = ["f2-b", "curated", "wikidata", "vpic", "review"];

describe("the catalog's dataset", () => {
  it("is what pnpm catalog:build wrote: its version is its content's hash", () => {
    const hash = createHash("sha256")
      .update(JSON.stringify({ makes, models, merges, removed, decided }))
      .digest("hex")
      .slice(0, 12);
    expect(file.version).toBe(hash);
  });

  it("lists every version it had, from the migration's to its own, so a deploy goes forward only", () => {
    const history = readFileSync("prisma/catalog/versions.txt", "utf8")
      .split("\n")
      .filter(Boolean);
    expect(history[0]).toBe("f2-e");
    expect(history.at(-1)).toBe(file.version);
  });

  it("offers nothing Administración removed", () => {
    expect(models.filter((m) => removed.models.includes(m.id))).toEqual([]);
    expect(makes.filter((m) => removed.makes.includes(m.id))).toEqual([]);
  });

  it("names each make once, whatever its case, accents, spaces or signs", () => {
    for (const m of makes) {
      expect(m.id).toMatch(SLUG);
      expect(m.name).toBe(m.name.trim());
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.name.length).toBeLessThanOrEqual(60);
    }
    const folded = makes.map((m) => fold(m.name));
    expect(folded.filter((n, i) => folded.indexOf(n) !== i)).toEqual([]);
  });

  it("names each model once in its make, of a make it has, with a type and a source", () => {
    const ids = new Set(makes.map((m) => m.id));
    const seen = new Set<string>();
    const twice: string[] = [];
    for (const m of models) {
      expect(ids.has(m.make)).toBe(true);
      expect(m.id).toMatch(SLUG);
      // One Administración added has the id its decision gave it.
      expect(m.id.startsWith(`${m.make}-`) || m.from.includes("review")).toBe(
        true,
      );
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.name.length).toBeLessThanOrEqual(60);
      expect(m.types.length).toBeGreaterThan(0);
      expect(
        m.types.every((t) => (VEHICLE_TYPES as readonly string[]).includes(t)),
      ).toBe(true);
      expect(m.from.length).toBeGreaterThan(0);
      expect(m.from.every((s) => SOURCES.includes(s))).toBe(true);
      const key = `${m.make}|${fold(m.name)}`;
      if (seen.has(key)) twice.push(m.id);
      seen.add(key);
    }
    expect(twice).toEqual([]);
    expect(new Set(models.map((m) => m.id)).size).toBe(models.length);
  });

  it("gives every make a model, so each is offered for some type", () => {
    const withModels = new Set(models.map((m) => m.make));
    expect(makes.filter((m) => !withModels.has(m.id))).toEqual([]);
  });

  it("merges a gone model into one it holds", () => {
    const ids = new Set(models.map((m) => m.id));
    for (const [from, to] of Object.entries(merges.models)) {
      expect(ids.has(from)).toBe(false);
      expect(ids.has(to)).toBe(true);
    }
  });

  it("answers a type with tens of makes, and a make and type with tens of models, never the whole catalog", () => {
    const all = makes.length + models.length;
    const byType = VEHICLE_TYPES.map(
      (t) =>
        new Set(models.filter((m) => m.types.includes(t)).map((m) => m.make))
          .size,
    );
    const byMakeType = new Map<string, number>();
    for (const m of models)
      for (const t of m.types) {
        const k = `${m.make}|${t}`;
        byMakeType.set(k, (byMakeType.get(k) ?? 0) + 1);
      }
    const largest = Math.max(...byType, ...byMakeType.values());
    expect(largest).toBeLessThanOrEqual(150);
    expect(largest * 10).toBeLessThan(all);
  });
});

describe("the deploy's catalog step", () => {
  const history = ["f2-e", "aaa", "bbb", "ccc"];
  it("loads over a version this checkout built, and skips its own", () => {
    expect(loadsOver("f2-e", history)).toBe(true);
    expect(loadsOver("bbb", history)).toBe(true);
    expect(loadsOver("ccc", history)).toBe(false);
  });

  it("refuses a version this checkout never built: an older checkout, or a branch without main's newer dataset", () => {
    expect(() => loadsOver("ddd", history)).toThrow(
      "db:catalog: the database holds the catalog's ddd, which this checkout never built; deploy from a branch that has it (merge main first, docs/deploy.md §5.1).",
    );
  });
});

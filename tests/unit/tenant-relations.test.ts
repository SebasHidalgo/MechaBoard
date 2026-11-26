import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SHOP_COLUMN, TENANT_RELATIONS } from "@/server/db/tenant";

// Every relation from a non-shop model into a shop-scoped model must be listed, or the system
// client could reach shop data through a nested include, select, filter or write.
const SHOP_SCOPED = Object.keys(SHOP_COLUMN);
const schema = readFileSync("prisma/schema.prisma", "utf8");
const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(
  ([, name, body]) => ({ name, body }),
);

describe("TENANT_RELATIONS matches the schema", () => {
  for (const m of models.filter((m) => !SHOP_SCOPED.includes(m.name)))
    it(m.name, () => {
      const relations = [...m.body.matchAll(/^\s+(\w+)\s+(\w+)(\[\])?\??\s/gm)]
        .filter(([, , type]) => SHOP_SCOPED.includes(type))
        .map(([, field]) => field);
      expect([...(TENANT_RELATIONS[m.name] ?? [])].sort()).toEqual(
        relations.sort(),
      );
    });
});

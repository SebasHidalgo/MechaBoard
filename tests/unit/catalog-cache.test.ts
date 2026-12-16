import { beforeEach, describe, expect, it, vi } from "vitest";

// The catalog's lists (F2-G3) are cached for good by its version; the version itself is read again once a minute (F2-H).
const fake = vi.hoisted(() => ({ lives: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  cacheLife: (profile: string) => {
    fake.lives.push(profile);
  },
}));
vi.mock("@/server/db", () => ({
  withShop: async () => [],
  withCatalog: async (
    run: (db: Record<string, Record<string, () => unknown>>) => unknown,
  ) =>
    run({
      vehicleCatalogState: { findUnique: async () => ({ version: "v1" }) },
      vehicleMake: {
        findMany: async () => [{ id: "toyota", name: "Toyota" }],
      },
      vehicleModel: {
        findMany: async () => [{ id: "toyota-hilux", name: "Hilux" }],
      },
    }),
}));
const { modelsFor } = await import("@/server/modules/customers/catalog");

beforeEach(() => {
  fake.lives = [];
});

describe("the catalog's cache", () => {
  it("checks the dataset's version once a minute, and keeps each version's lists", async () => {
    expect(await modelsFor("toyota", "pickup")).toEqual([
      { id: "toyota-hilux", name: "Hilux" },
    ]);
    expect(fake.lives).toEqual(["minutes", "max", "max"]);
  });
});

import { describe, expect, it } from "vitest";
import {
  applyDecisions,
  NO_DECISIONS,
} from "../../tools/catalog/decisions.mjs";

// What Administración decided, put into the dataset by the build (docs/f2.md, "The catalog").
type Model = {
  id: string;
  make: string;
  name: string;
  types: string[];
  from: string[];
};
const model = (id: string, name: string, over: Partial<Model> = {}) => ({
  id,
  make: id.split("-")[0],
  name,
  types: ["motorcycle"],
  from: ["f2-b"],
  ...over,
});
const base = () => ({
  makes: [
    { id: "katana", name: "Katana" },
    { id: "honda", name: "Honda" },
  ],
  models: [
    model("katana-smx", "SMX"),
    model("katana-kz", "KZ"),
    model("honda-dio", "Dio", { from: ["f2-b", "vpic"] }),
  ],
  merges: { models: {} as Record<string, string> },
});
const decided = (d: Partial<typeof NO_DECISIONS>) =>
  applyDecisions(base(), { ...NO_DECISIONS, ...d });
const byId = (r: { models: Model[] }, id: string) =>
  r.models.find((m) => m.id === id);

describe("what Administración decided", () => {
  it("nothing decided changes nothing", () => {
    expect(decided({})).toEqual({
      ...base(),
      removed: { makes: [], models: [] },
      problems: [],
    });
  });

  it("a new make comes with its model; a model of a make there is joins it; two texts for the same one are one", () => {
    const r = decided({
      add: [
        { type: "motorcycle", make: "Zónda Ñ", model: "Z 150" },
        { type: "moped", make: "zonda n", model: "z-150" },
        { type: "moped", makeId: "honda", make: "Honda", model: "Elite" },
      ],
    });
    expect(r.problems).toEqual([]);
    expect(r.makes.slice(2)).toEqual([{ id: "zonda-n", name: "Zónda Ñ" }]);
    expect(r.models.slice(3)).toEqual([
      {
        id: "zonda-n-z-150",
        make: "zonda-n",
        name: "Z 150",
        types: ["motorcycle", "moped"],
        from: ["review"],
      },
      {
        id: "honda-elite",
        make: "honda",
        name: "Elite",
        types: ["moped"],
        from: ["review"],
      },
    ]);
  });

  it("a model offered for one more type, and a name that is right", () => {
    const r = decided({
      offer: [{ model: "honda-dio", type: "moped" }],
      right: ["katana-smx"],
    });
    expect(byId(r, "honda-dio")?.types).toEqual(["motorcycle", "moped"]);
    expect(byId(r, "katana-smx")?.from).toEqual(["f2-b", "review"]);
  });

  it("a corrected name keeps its id, so its vehicles show it; into one there is, it is merged", () => {
    const r = decided({ rename: { "katana-smx": "SMX 200" } });
    expect(byId(r, "katana-smx")).toMatchObject({
      name: "SMX 200",
      from: ["f2-b", "review"],
    });
    const twin = decided({
      rename: { "katana-smx": "kz" },
      offer: [{ model: "katana-smx", type: "moped" }],
    });
    expect(byId(twin, "katana-smx")).toBeUndefined();
    expect(twin.merges.models).toEqual({ "katana-smx": "katana-kz" });
    expect(byId(twin, "katana-kz")).toMatchObject({
      types: ["motorcycle", "moped"],
      from: ["f2-b", "review"],
    });
  });

  it("two names may trade in one go", () => {
    const r = decided({ rename: { "katana-smx": "KZ", "katana-kz": "SMX" } });
    expect(r.problems).toEqual([]);
    expect([byId(r, "katana-smx")?.name, byId(r, "katana-kz")?.name]).toEqual([
      "KZ",
      "SMX",
    ]);
  });

  it("a removed name is said, and its make with its last one; added again, it is not removed", () => {
    const one = decided({ remove: ["katana-smx"] });
    expect(one.removed).toEqual({ makes: [], models: ["katana-smx"] });
    const all = decided({ remove: ["katana-smx", "katana-kz"] });
    expect(all.makes.map((m) => m.id)).toEqual(["honda"]);
    expect(all.removed).toEqual({
      makes: ["katana"],
      models: ["katana-kz", "katana-smx"],
    });
    const back = decided({
      remove: ["katana-smx", "katana-kz"],
      add: [{ type: "moped", makeId: "katana", make: "Katana", model: "SMX" }],
    });
    expect(back.removed).toEqual({ makes: [], models: ["katana-kz"] });
    expect(byId(back, "katana-smx")?.types).toEqual(["moped"]);
  });

  it.each([
    [{ right: ["no-existe"] }, "right: no-existe is no model"],
    [{ rename: { "no-existe": "X" } }, "rename: no-existe is no model"],
    [{ remove: ["no-existe"] }, "remove: no-existe is no model"],
    [
      { offer: [{ model: "no-existe", type: "moped" }] },
      "offer: no-existe is no model",
    ],
    [
      { remove: ["katana-smx"], rename: { "katana-kz": "SMX" } },
      "rename: katana-kz takes the name of katana-smx, removed and maybe in use; merge it by hand",
    ],
  ] as const)("%j is a problem to fix by hand", (d, problem) => {
    expect(decided(d as Partial<typeof NO_DECISIONS>).problems).toEqual([
      `decisions: ${problem}`,
    ]);
  });
});

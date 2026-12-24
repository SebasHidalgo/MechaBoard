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
      skipped: [],
    });
  });

  it("a new make comes with its model; a model of a make there is joins it; one name for two types is one model", () => {
    const zonda = "zondan-z150-added";
    const r = decided({
      add: [
        { id: zonda, type: "motorcycle", make: "Zónda Ñ", model: "Z 150" },
        { id: zonda, type: "moped", make: "zonda n", model: "z-150" },
        {
          id: "honda-elite-added",
          type: "moped",
          makeId: "honda",
          make: "Honda",
          model: "Elite",
        },
      ],
    });
    expect(r.makes.slice(2)).toEqual([{ id: "zonda-n", name: "Zónda Ñ" }]);
    expect(r.models.slice(3)).toEqual([
      {
        id: zonda,
        make: "zonda-n",
        name: "z-150",
        types: ["motorcycle", "moped"],
        from: ["review"],
      },
      {
        id: "honda-elite-added",
        make: "honda",
        name: "Elite",
        types: ["moped"],
        from: ["review"],
      },
    ]);
  });

  it("a model offered for one more type", () => {
    const r = decided({ offer: [{ model: "honda-dio", type: "moped" }] });
    expect(byId(r, "honda-dio")?.types).toEqual(["motorcycle", "moped"]);
  });

  it("a corrected name keeps its id, so its vehicles show it; into one there is, it is merged", () => {
    const r = decided({ rename: { "katana-smx": "SMX 200" } });
    expect(byId(r, "katana-smx")?.name).toBe("SMX 200");
    const twin = decided({
      rename: { "katana-smx": "kz" },
      offer: [{ model: "katana-smx", type: "moped" }],
    });
    expect(byId(twin, "katana-smx")).toBeUndefined();
    expect(twin.merges.models).toEqual({ "katana-smx": "katana-kz" });
    expect(byId(twin, "katana-kz")).toMatchObject({
      name: "KZ",
      types: ["motorcycle", "moped"],
    });
  });

  it("two names may trade in one go", () => {
    const r = decided({ rename: { "katana-smx": "KZ", "katana-kz": "SMX" } });
    expect([byId(r, "katana-smx")?.name, byId(r, "katana-kz")?.name]).toEqual([
      "KZ",
      "SMX",
    ]);
  });

  it.each([
    ["last", ["katana-a", "katana-b", "katana-c"]],
    ["first", ["katana-c", "katana-a", "katana-b"]],
  ])(
    "several names corrected to one there is join it, never each other: it comes %s",
    (_, order) => {
      const names: Record<string, string> = {
        "katana-a": "A",
        "katana-b": "B",
        "katana-c": "Kilo",
      };
      const r = applyDecisions(
        { ...base(), models: order.map((id) => model(id, names[id])) },
        {
          ...NO_DECISIONS,
          rename: { "katana-a": "Kilo", "katana-b": "KILO" },
        },
      );
      expect(r.models.map((m) => m.id)).toEqual(["katana-c"]);
      expect(r.merges.models).toEqual({
        "katana-a": "katana-c",
        "katana-b": "katana-c",
      });
    },
  );

  it("a merge the dataset had follows its model where it went, or out", () => {
    const old = { "katana-viejo": "katana-smx" };
    const over = (d: Partial<typeof NO_DECISIONS>) =>
      applyDecisions(
        { ...base(), merges: { models: { ...old } } },
        { ...NO_DECISIONS, ...d },
      );
    expect(over({ rename: { "katana-smx": "KZ" } }).merges.models).toEqual({
      "katana-viejo": "katana-kz",
      "katana-smx": "katana-kz",
    });
    const out = over({ remove: ["katana-smx"] });
    expect(out.merges.models).toEqual({});
    expect(out.removed.models).toEqual(["katana-smx", "katana-viejo"]);
  });

  it("the name one had before its correction may be added: it is another model", () => {
    const r = decided({
      rename: { "katana-smx": "SMX 200" },
      add: [
        {
          id: "katana-smx-added",
          type: "moped",
          makeId: "katana",
          make: "Katana",
          model: "SMX",
        },
      ],
    });
    expect(byId(r, "katana-smx")).toMatchObject({
      name: "SMX 200",
      types: ["motorcycle"],
    });
    expect(byId(r, "katana-smx-added")).toMatchObject({
      name: "SMX",
      types: ["moped"],
    });
  });

  it("an added name can be corrected, removed, or found in the sources later", () => {
    const add = [
      {
        id: "honda-elit-added",
        type: "moped",
        makeId: "honda",
        make: "Honda",
        model: "Elit",
      },
    ];
    const id = add[0].id;
    expect(byId(decided({ add, rename: { [id]: "Elite" } }), id)?.name).toBe(
      "Elite",
    );
    const gone = decided({ add, remove: [id] });
    expect(byId(gone, id)).toBeUndefined();
    expect(gone.removed.models).toEqual([id]);
    const known = decided({ add, rename: { [id]: "dio" } });
    expect(known.merges.models).toEqual({ [id]: "honda-dio" });
    expect(byId(known, "honda-dio")?.types).toEqual(["motorcycle", "moped"]);
  });

  it("a removed name is said, and its make with its last one, a make that was only added too", () => {
    const one = decided({ remove: ["katana-smx"] });
    expect(one.removed).toEqual({ makes: [], models: ["katana-smx"] });
    const all = decided({ remove: ["katana-smx", "katana-kz"] });
    expect(all.makes.map((m) => m.id)).toEqual(["honda"]);
    expect(all.removed).toEqual({
      makes: ["katana"],
      models: ["katana-kz", "katana-smx"],
    });
    const id = "zonda-z150-added";
    const added = decided({
      add: [{ id, type: "moped", make: "Zonda", model: "Z 150" }],
      remove: [id],
    });
    expect(added.makes).toEqual(base().makes);
    expect(added.removed).toEqual({ makes: ["zonda"], models: [id] });
  });

  it("a removed name that another takes is merged into it: a vehicle that has it keeps reading it", () => {
    const r = decided({
      remove: ["katana-smx"],
      rename: { "katana-kz": "SMX" },
    });
    expect(byId(r, "katana-kz")).toMatchObject({
      name: "SMX",
      types: ["motorcycle"],
    });
    expect(r.merges.models).toEqual({ "katana-smx": "katana-kz" });
    expect(r.removed.models).toEqual([]);
  });

  it("an answer over a model the dataset no longer has is passed over and said: the file is whole each time", () => {
    const r = decided({
      rename: { "no-esta": "X" },
      offer: [{ model: "no-esta", type: "moped" }],
      remove: ["no-esta"],
    });
    expect(r.models).toEqual(base().models);
    expect(r.skipped).toEqual([
      "rename: no-esta is no model",
      "offer: no-esta is no model",
    ]);
  });

  it("two names the dataset itself repeats are left for the build to refuse", () => {
    const twice = { ...base() };
    twice.models.push(model("katana-kz-2", "kz"));
    expect(applyDecisions(twice, NO_DECISIONS).models).toHaveLength(4);
  });
});

import { describe, expect, it } from "vitest";
import { applyFiles } from "../../tools/catalog/decisions.mjs";

// Administración's files put into the dataset by its build (docs/f2.md, "The catalog's decisions"), one over what the ones before it left.

type File = Parameters<typeof applyFiles>[1][number];
const model = (id: string, name: string, types = ["motorcycle"]) => ({
  id,
  make: id.split("-")[0],
  name,
  types,
  from: ["f2-b"],
});
const base = () => ({
  makes: [
    { id: "katana", name: "Katana" },
    { id: "honda", name: "Honda" },
  ],
  models: [
    model("katana-smx", "SMX"),
    model("katana-kz", "KZ"),
    model("honda-dio", "Dio"),
  ],
  merges: { models: {} as Record<string, string> },
  removed: [] as string[],
});
const add = (
  id: string,
  type: string,
  makeId: string,
  make: string,
  name: string,
) => ({ id, type, makeId, make, model: name });
/** Files as they were downloaded, each after the one before it was deployed. */
const chain = (...files: Partial<File>[]) =>
  files.map((f, i): File => ({
    after: i ? `r${i}` : null,
    upto: `r${i + 1}`,
    add: [],
    offer: [],
    rename: {},
    remove: [],
    ...f,
  }));
const after = (...files: Partial<File>[]) =>
  applyFiles(base(), chain(...files));
const byId = (r: ReturnType<typeof applyFiles>, id: string) =>
  r.models.find((m) => m.id === id);

describe("the files Administración gave", () => {
  it("none changes nothing", () => {
    expect(applyFiles(base(), [])).toEqual({
      ...base(),
      merges: { models: {}, byHand: [] },
      removed: { makes: [], models: [] },
      decided: [],
      problems: [],
    });
  });

  it("are applied in the order of their answers, whatever the order they are read in", () => {
    const files = chain(
      { rename: { "katana-smx": "Uno" } },
      { rename: { "katana-smx": "Dos" } },
      { rename: { "katana-smx": "Tres" } },
    );
    const r = applyFiles(base(), [files[2], files[0], files[1]]);
    expect(byId(r, "katana-smx")?.name).toBe("Tres");
    expect(r.decided).toEqual(["r1", "r2", "r3"]);
  });

  it("one that follows none of them, or two over the same answers, is a problem", () => {
    const [one, two, three] = chain({}, {}, {});
    expect(applyFiles(base(), [one, three]).problems).toEqual([
      "decisions: no file ends at r2, where one starts",
    ]);
    expect(
      applyFiles(base(), [one, two, { ...two, upto: "r9" }]).problems,
    ).toEqual(["decisions: two files start at r1"]);
  });
});

describe("a name added", () => {
  const Z150 = "zondan-z150-added";

  it("brings its new make; joins one there is; and is one model for two types", () => {
    const r = after({
      add: [
        add(Z150, "motorcycle", "zondan", "Zónda Ñ", "Z 150"),
        add(Z150, "moped", "zondan", "Zónda Ñ", "Z 150"),
        add("honda-elite-added", "moped", "honda", "Honda", "Elite"),
      ],
    });
    expect(r.makes.slice(2)).toEqual([{ id: "zondan", name: "Zónda Ñ" }]);
    expect(r.models.slice(3)).toEqual([
      {
        id: Z150,
        make: "zondan",
        name: "Z 150",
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

  it("keeps its make's id however the make is written later, and the last way it was written", () => {
    const r = after(
      { add: [add(Z150, "motorcycle", "zondan", "zonda ñ", "Z 150")] },
      { add: [add(Z150, "motorcycle", "zondan", "Zónda Ñ", "Z-150")] },
    );
    expect(r.makes.slice(2)).toEqual([{ id: "zondan", name: "Zónda Ñ" }]);
    expect(byId(r, Z150)).toMatchObject({ make: "zondan", name: "Z-150" });
  });

  it("may have the name another model had before its correction", () => {
    const r = after(
      { rename: { "katana-smx": "SMX 200" } },
      { add: [add("katana-smx-added", "moped", "katana", "Katana", "SMX")] },
    );
    expect(byId(r, "katana-smx")).toMatchObject({
      name: "SMX 200",
      types: ["motorcycle"],
    });
    expect(byId(r, "katana-smx-added")).toMatchObject({
      name: "SMX",
      types: ["moped"],
    });
  });

  it("is merged into the dataset's own once a source brings it", () => {
    const files = chain({
      add: [add("honda-elite-added", "moped", "honda", "Honda", "Elite")],
    });
    const now = base();
    now.models.push(model("honda-elite", "ELITE"));
    const r = applyFiles(now, files);
    expect(byId(r, "honda-elite")).toMatchObject({
      name: "ELITE",
      types: ["motorcycle", "moped"],
    });
    expect(r.merges.models).toEqual({ "honda-elite-added": "honda-elite" });
    expect(r.models).toHaveLength(4);
  });

  it("and corrected since, is itself though a source brings the name it had", () => {
    const now = base();
    now.models.push(model("honda-elite", "ELITE"));
    const r = applyFiles(
      now,
      chain(
        { add: [add("honda-elite-added", "moped", "honda", "Honda", "Elite")] },
        { rename: { "honda-elite-added": "Elite 2" } },
      ),
    );
    expect(byId(r, "honda-elite-added")).toMatchObject({
      name: "Elite 2",
      types: ["moped"],
    });
    expect(byId(r, "honda-elite")).toMatchObject({ name: "ELITE" });
    expect(r.merges.models).toEqual({});
    expect(r.problems).toEqual([]);
  });

  it("removed and added again has the type it was added for alone", () => {
    const again = add(Z150, "moped", "zondan", "Zónda Ñ", "Z150");
    const r = after(
      { add: [add(Z150, "motorcycle", "zondan", "Zónda Ñ", "Z 150")] },
      { remove: [Z150] },
      { add: [again] },
    );
    expect(byId(r, Z150)).toMatchObject({ name: "Z150", types: ["moped"] });
    expect(r.makes.map((m) => m.id)).toContain("zondan");
    expect(r.removed).toEqual({ makes: [], models: [] });
  });
});

describe("a name corrected", () => {
  it("keeps its id, so its vehicles read it", () => {
    const r = after({ rename: { "katana-smx": "SMX 200" } });
    expect(byId(r, "katana-smx")?.name).toBe("SMX 200");
  });

  it("into one there is, is merged into it, with its types", () => {
    const r = after({
      rename: { "katana-smx": "kz" },
      offer: [{ model: "katana-smx", type: "moped" }],
    });
    expect(byId(r, "katana-smx")).toBeUndefined();
    expect(r.merges.models).toEqual({ "katana-smx": "katana-kz" });
    expect(byId(r, "katana-kz")).toMatchObject({
      name: "KZ",
      types: ["motorcycle", "moped"],
    });
  });

  it("into one there is, lends it its types while they are one, and no longer", () => {
    const own = base();
    own.models[1].types = ["moped"];
    own.models.push(model("katana-x", "SMX 2"));
    const files = chain(
      { rename: { "katana-kz": "SMX" } },
      { offer: [{ model: "katana-kz", type: "quad" }] },
      { rename: { "katana-kz": "KZ" } },
    );
    expect(
      byId(applyFiles(own, files.slice(0, 2)), "katana-smx")?.types,
    ).toEqual(["motorcycle", "moped", "quad"]);
    const r = applyFiles(own, files);
    expect(byId(r, "katana-smx")?.types).toEqual(["motorcycle"]);
    expect(byId(r, "katana-kz")?.types).toEqual(["moped", "quad"]);
  });

  it("may trade with another in one file", () => {
    const r = after({ rename: { "katana-smx": "KZ", "katana-kz": "SMX" } });
    expect([byId(r, "katana-smx")?.name, byId(r, "katana-kz")?.name]).toEqual([
      "KZ",
      "SMX",
    ]);
  });

  it.each([
    ["last", ["katana-a", "katana-b", "katana-c"]],
    ["first", ["katana-c", "katana-a", "katana-b"]],
  ])(
    "with others into the same one, all join it and never each other: it comes %s",
    (_, order) => {
      const names: Record<string, string> = {
        "katana-a": "A",
        "katana-b": "B",
        "katana-c": "Kilo",
      };
      const r = applyFiles(
        { ...base(), models: order.map((id) => model(id, names[id])) },
        chain({ rename: { "katana-a": "Kilo", "katana-b": "KILO" } }),
      );
      expect(r.models.map((m) => m.id)).toEqual(["katana-c"]);
      expect(r.merges.models).toEqual({
        "katana-a": "katana-c",
        "katana-b": "katana-c",
      });
    },
  );

  it("and merged stays merged whatever becomes of the one it joined", () => {
    const merge = { rename: { "katana-smx": "KZ" } };
    const renamed = after(merge, { rename: { "katana-kz": "KZ 200" } });
    expect(renamed.models.map((m) => m.name)).toEqual(["KZ 200", "Dio"]);
    expect(renamed.merges.models).toEqual({ "katana-smx": "katana-kz" });
    const gone = after(merge, { remove: ["katana-kz"] });
    expect(gone.models.map((m) => m.name)).toEqual(["Dio"]);
    expect(gone.merges.models).toEqual({});
    expect(gone.removed).toEqual({
      makes: ["katana"],
      models: ["katana-kz", "katana-smx"],
    });
    const on = after(
      merge,
      { rename: { "katana-kz": "Dos" } },
      {
        add: [add("katana-tres-added", "moped", "katana", "Katana", "Tres")],
        rename: { "katana-kz": "Tres" },
      },
    );
    expect(on.merges.models).toEqual({
      "katana-smx": "katana-kz",
      "katana-tres-added": "katana-kz",
    });
  });

  it("takes along what the dataset had merged into it", () => {
    const old = {
      ...base(),
      merges: { models: { "katana-viejo": "katana-smx" } },
    };
    expect(
      applyFiles(old, chain({ rename: { "katana-smx": "KZ" } })).merges.models,
    ).toEqual({ "katana-viejo": "katana-kz", "katana-smx": "katana-kz" });
    const out = applyFiles(old, chain({ remove: ["katana-smx"] }));
    expect(out.merges.models).toEqual({});
    expect(out.removed.models).toEqual(["katana-smx", "katana-viejo"]);
  });

  it("is itself again, with its types, when a correction already published is taken back", () => {
    const r = after(
      { rename: { "katana-smx": "KZ" } },
      { rename: { "katana-smx": "SMX" } },
    );
    expect(byId(r, "katana-smx")).toMatchObject({
      name: "SMX",
      types: ["motorcycle"],
    });
    expect(r.merges.models).toEqual({});
  });
});

describe("a name removed", () => {
  it("is said, and its make with its last one, one that was only added too", () => {
    const one = after({ remove: ["katana-smx"] });
    expect(one.removed).toEqual({ makes: [], models: ["katana-smx"] });
    const all = after({ remove: ["katana-smx"] }, { remove: ["katana-kz"] });
    expect(all.makes.map((m) => m.id)).toEqual(["honda"]);
    expect(all.removed).toEqual({
      makes: ["katana"],
      models: ["katana-kz", "katana-smx"],
    });
    const id = "zonda-z150-added";
    const added = after(
      { add: [add(id, "moped", "zonda", "Zonda", "Z 150")] },
      { remove: [id] },
    );
    expect(added.makes).toEqual(base().makes);
    expect(added.removed).toEqual({ makes: ["zonda"], models: [id] });
  });

  it("comes back whole, under the name it is given, with its make", () => {
    const r = after(
      { remove: ["katana-smx", "katana-kz"] },
      { rename: { "katana-smx": "SMX 200" } },
    );
    expect(byId(r, "katana-smx")).toEqual(model("katana-smx", "SMX 200"));
    expect(r.removed).toEqual({ makes: [], models: ["katana-kz"] });
  });

  it("whose name another takes is merged into it, then or later: a vehicle that has it keeps reading it", () => {
    for (const files of [
      [{ remove: ["katana-smx"], rename: { "katana-kz": "SMX" } }],
      [{ remove: ["katana-smx"] }, { rename: { "katana-kz": "smx" } }],
    ]) {
      const r = after(...files);
      expect(byId(r, "katana-kz")?.types).toEqual(["motorcycle"]);
      expect(r.merges.models).toEqual({ "katana-smx": "katana-kz" });
      expect(r.removed.models).toEqual([]);
    }
  });
});

describe("a name offered for one more type", () => {
  it("has it, with those it had", () => {
    const r = after({ offer: [{ model: "honda-dio", type: "moped" }] });
    expect(byId(r, "honda-dio")?.types).toEqual(["motorcycle", "moped"]);
  });
});

describe("the build", () => {
  it("is told of an answer over a model the dataset does not have", () => {
    const r = after({
      rename: { "no-esta": "X" },
      offer: [{ model: "tampoco", type: "moped" }],
      remove: ["da-igual"],
    });
    expect(r.models).toEqual(base().models);
    expect(r.problems).toEqual([
      "decisions: no-esta to correct is no model",
      "decisions: tampoco to offer is no model",
    ]);
  });

  it("passes over an answer over a model the dataset itself joined to another since", () => {
    const old = { ...base(), merges: { models: { viejo: "katana-kz" } } };
    const r = applyFiles(old, chain({ rename: { viejo: "X" } }));
    expect(r.models).toEqual(base().models);
    expect(r.problems).toEqual([]);
  });

  it("passes over whatever was said of a model the dataset's own hand removed", () => {
    const own = base();
    own.models = own.models.filter((m) => m.id !== "katana-kz");
    own.removed = ["katana-kz"];
    const r = applyFiles(
      own,
      chain(
        { offer: [{ model: "katana-kz", type: "moped" }] },
        { rename: { "katana-kz": "KZ 2" } },
        { remove: ["katana-kz"] },
      ),
    );
    expect(r.problems).toEqual([]);
    expect(r.models).toEqual(own.models);
    expect(r.removed.models).toEqual([]);
  });

  it("is told of a make added by hand under another id than the one an answer gave it, and a removal left", () => {
    const own = base();
    own.makes.push({ id: "gran-muro", name: "Gran Muro" });
    own.models.push(model("gran-muro-poer", "Poer"));
    const poer = "granmuro-poer-added";
    expect(
      applyFiles(
        own,
        chain(
          { add: [add(poer, "pickup", "granmuro", "GRAN MURO", "Poer")] },
          { remove: [poer] },
        ),
      ).problems,
    ).toEqual([
      "decisions: GRAN MURO was granmuro, and a vehicle may still have it; gran-muro takes that id",
    ]);
  });

  it("is left the names the dataset itself repeats, to refuse them", () => {
    const twice = base();
    twice.models.push(model("katana-kz-2", "kz"));
    expect(applyFiles(twice, []).models).toHaveLength(4);
  });
});

import { describe, expect, it } from "vitest";
import { applyFiles } from "../../tools/catalog/decisions.mjs";
import { fold } from "../../tools/catalog/inputs.mjs";
import { catalogWorld, type File, type World } from "./support/catalog";

// Administración's answers over several deploys: the file, the build and the load, each one's own (docs/f2.md, "The catalog's decisions").

const {
  people,
  zz,
  key,
  MAKE,
  model,
  world,
  vehicle,
  entries,
  names,
  nameOf,
  decide,
  review,
  download,
  changes,
  deploy,
  publish,
  typeAgain,
  offered,
  modelOf,
} = catalogWorld("deploys");
const NAJA = `${zz}-naja`;
const TAIPAN = `${zz}-taipan`;
const Z150 = `${zz}-z150-added`;
const REFUSED = /answered again/;
type Client = World["c"];

const typed = (c: Client, modelOther = "z ciento", type = "motorcycle") =>
  vehicle(c, { type, make: zz, modelOther });
const group = async (c: Client, text = "z ciento", type = "motorcycle") =>
  (await entries(c, text)).find((e) => e.type === type)!;
const add = async (
  c: Client,
  modelName: string,
  { text = "z ciento", type = "motorcycle", makeName = MAKE } = {},
) =>
  decide(c, (await group(c, text, type)).entry, {
    answer: "added",
    makeName,
    modelName,
  });
const undo = async (c: Client, text?: string, type?: string) =>
  decide(c, (await group(c, text, type)).entry, { answer: "undone" });

describe("a name added", () => {
  it("is in the catalog with its deploy, and its group says so", () =>
    world(async (c, w) => {
      await typed(c);
      await add(c, "Z 150");
      expect(await group(c)).toMatchObject({ waits: true, applied: false });
      await publish(w);
      expect(await group(c)).toMatchObject({
        answer: "added",
        to_model_id: Z150,
        to_model: "Z 150",
        waits: false,
        applied: true,
      });
      expect(await offered(c, Z150)).toEqual({
        name: "Z 150",
        types: ["motorcycle"],
      });
      expect(await undo(c)).toBe("MB052");
    }));

  it("for one more type after its deploy is only offered for it", () =>
    world(async (c, w) => {
      await typed(c);
      await typed(c, "z ciento", "moped");
      await add(c, "Z 150");
      const first = await download(c);
      await add(c, "z-150", { type: "moped" });
      // Both are one name until then, as it was written last.
      expect((await group(c)).to_model).toBe("z-150");
      await deploy(w, first!);
      expect(await group(c, "z ciento", "moped")).toMatchObject({
        to_model: "Z 150",
        waits: true,
      });
      expect(await changes(c)).toEqual({
        offer: [{ model: Z150, type: "moped" }],
      });
      await publish(w);
      expect((await offered(c, Z150))?.types).toEqual(["moped", "motorcycle"]);
    }));

  it("of a new make keeps one make over its deploys, however each answer writes it", () =>
    world(async (c, w) => {
      const zonda = `zonda${key}`;
      for (const modelOther of ["uno", "dos", "tres"])
        await vehicle(c, { makeOther: `zonda ${zz}`, modelOther });
      const make = (text: string, makeName: string) =>
        add(c, text, { text, makeName });
      await make("uno", `zonda ${zz}`);
      await undo(c, "uno");
      await make("dos", `Zónda ${zz}`);
      await make("uno", `ZONDA-${zz}`);
      // Every group says the make as it will be published.
      expect(
        (await entries(c, zz)).filter((e) => e.answer).map((e) => e.to_make),
      ).toEqual([`ZONDA-${zz}`, `ZONDA-${zz}`]);
      await publish(w);
      await make("tres", `Zonda ${zz}`);
      await publish(w);
      const made = await c.query(
        `SELECT m.id, m.name, count(d.id)::int AS n FROM vehicle_makes m
         JOIN vehicle_models d ON d.make_id = m.id WHERE m.id LIKE 'zonda%' GROUP BY 1, 2`,
      );
      expect(made.rows).toEqual([{ id: zonda, name: `ZONDA-${zz}`, n: 3 }]);
    }));

  it("removed, and kept by a vehicle, comes back with its group's new answer", () =>
    world(async (c, w) => {
      const own = await typed(c);
      await add(c, "Z 150");
      await publish(w);
      // Its vehicle has the name since, so no one removes it until its shop changes that.
      expect(await review(c, Z150, "removed")).toBe("MB053");
      await typeAgain(c, own, "z ciento");
      await review(c, Z150, "removed");
      const file = await download(c);
      await vehicle(c, { make: zz, model: Z150 });
      await deploy(w, file!);
      expect(await offered(c, Z150)).toBeUndefined();
      expect(await group(c)).toMatchObject({ answer: null, applied: false });
      expect(await nameOf(c, Z150)).toBeUndefined();
      // It is not in the catalog: no name to match, nothing to match it to.
      expect(
        await decide(c, (await group(c)).entry, {
          answer: "matched",
          model: Z150,
        }),
      ).toBe("MB052");
      expect(await add(c, "Z-150")).toHaveLength(1);
      await publish(w);
      expect(await offered(c, Z150)).toEqual({
        name: "Z-150",
        types: ["motorcycle"],
      });
    }));

  it("undone after its file was downloaded is in the catalog, to be reviewed, and its group waits for an answer", () =>
    world(async (c, w) => {
      await typed(c);
      await add(c, "Z 150");
      const file = await download(c);
      await undo(c);
      expect(await download(c)).toBeNull();
      await deploy(w, file!);
      expect(await group(c)).toMatchObject({ answer: null, applied: false });
      expect(await nameOf(c, Z150)).toMatchObject({ answer: null });
      expect(await add(c, "Z 150")).toBe("MB054");
    }));

  it("whose name another had is another model, though its id was taken", () =>
    world(async (c, w) => {
      await typed(c);
      await add(c, "Z 150");
      await publish(w);
      await review(c, Z150, "corrected", { name: "Z 200" });
      await publish(w);
      await typed(c, "la otra", "moped");
      await add(c, "Z 150", { text: "la otra", type: "moped" });
      await publish(w);
      expect(await offered(c, Z150)).toMatchObject({ name: "Z 200" });
      expect(await offered(c, `${Z150}-2`)).toEqual({
        name: "Z 150",
        types: ["moped"],
      });
    }));

  it("again, once it was joined to another, is a model of its own", () =>
    world(async (c, w) => {
      await typed(c);
      await add(c, "Z 150");
      await publish(w);
      await review(c, Z150, "corrected", { name: "Seguro" });
      await publish(w);
      await typed(c, "la otra", "moped");
      await add(c, "Z 150", { text: "la otra", type: "moped" });
      expect(await group(c, "la otra", "moped")).toMatchObject({
        to_model: "Z 150",
        waits: true,
      });
      await publish(w);
      expect(await offered(c, `${Z150}-2`)).toEqual({
        name: "Z 150",
        types: ["moped"],
      });
      expect((await offered(c, `${zz}-seguro`))?.name).toBe("Seguro");
    }));

  it("as one removed that a vehicle still has, takes that vehicle along", () =>
    world(async (c, w) => {
      await review(c, "naja", "removed");
      const file = await download(c);
      const car = await vehicle(c, { make: zz, model: NAJA });
      await deploy(w, file!);
      await typed(c);
      await add(c, "naja ñ");
      await publish(w);
      expect(await modelOf(c, car)).toBe(`${zz}-najan-added`);
      expect((await offered(c, `${zz}-najan-added`))?.name).toBe("naja ñ");
    }));

  it("of a new make the dataset gained by hand meanwhile, with its hyphens, is that make's", () =>
    world(async (c, w) => {
      await vehicle(c, { makeOther: `gran ${zz}`, modelOther: "poer" });
      await add(c, "Poer", { text: "poer", makeName: `Gran ${zz}` });
      const old = await download(c);
      const hand = `gran-${zz}`;
      w.base.makes.push({ id: hand, name: `Gran ${zz}` });
      w.base.models.push({
        ...model("x", "Wingle"),
        id: `${hand}-wingle`,
        make: hand,
      });
      await deploy(w);
      expect(old!.add[0].makeId).toBe(`gran${key}`);
      await publish(w);
      expect(await group(c, "poer")).toMatchObject({
        applied: true,
        to_make_id: hand,
        to_make: `Gran ${zz}`,
      });
    }));

  it("a source brings too is that one's, and its group says so", () =>
    world(async (c, w) => {
      await typed(c, "z ciento", "moped");
      await add(c, "Z 150", { type: "moped" });
      await publish(w);
      w.base.models.push(model("z150", "Z-150", ["motorcycle"], ["vpic"]));
      await deploy(w);
      expect(await group(c, "z ciento", "moped")).toMatchObject({
        answer: "added",
        to_model_id: `${zz}-z150`,
        to_model: "Z-150",
        applied: true,
      });
      // The source's name is reviewed by no one.
      expect(await nameOf(c, `${zz}-z150`)).toBeUndefined();
    }));
});

describe("a name reviewed", () => {
  it("corrected, is published; corrected again, too; and so is one a source confirms since", () =>
    world(async (c, w) => {
      await review(c, "naja", "corrected", { name: "Naga" });
      await publish(w);
      expect(await nameOf(c, NAJA)).toMatchObject({
        name: "Naga",
        answer: "corrected",
        new_name: null,
        waits: false,
      });
      expect(await review(c, "naja", "undone")).toBe("MB052");
      w.base.models[0].from.push("wikidata");
      await deploy(w);
      expect(
        await review(c, "naja", "corrected", { name: "Naja 2" }),
      ).toHaveLength(1);
      await publish(w);
      expect((await offered(c, NAJA))?.name).toBe("Naja 2");
      expect(await review(c, "naja", "removed")).toHaveLength(1);
      await publish(w);
      expect(await offered(c, NAJA)).toBeUndefined();
    }));

  it("and joined to another, stays joined when that one is corrected or removed", () =>
    world(async (c, w) => {
      const car = await vehicle(c, { make: zz, model: NAJA });
      await review(c, "naja", "corrected", { name: "taipan 200" });
      await publish(w);
      expect(await modelOf(c, car)).toBe(TAIPAN);
      await review(c, "taipan", "corrected", { name: "Taipán 250" });
      await publish(w);
      expect((await names(c)).map((n) => n.name)).toEqual(["Taipán 250"]);
      await c.query("DELETE FROM vehicles WHERE id = $1", [car]);
      await review(c, "taipan", "removed");
      await publish(w);
      expect(await names(c)).toEqual([]);
    }));

  it.each([
    ["undone", null],
    ["right", null],
    ["corrected", "Naga"],
  ])(
    "removed, and %s after its file was downloaded: that file is refused, and the name never leaves",
    (answer, name) =>
      world(async (c, w) => {
        await review(c, "naja", "removed");
        const file = await download(c);
        await review(c, "naja", answer, { name });
        await expect(deploy(w, file!)).rejects.toThrow(REFUSED);
        await expect(deploy(w, file!)).rejects.toThrow("«Naja Ñ»");
        expect(await offered(c, NAJA)).toMatchObject({ name: "Naja Ñ" });
        if (name) await publish(w);
        // Nothing waits: the file is taken out, and the deploy goes without it.
        else expect(await download(c)).toBeNull();
        await deploy(w);
        expect((await offered(c, NAJA))?.name).toBe(name ?? "Naja Ñ");
      }),
  );

  it.each([
    ["undone", null],
    ["right", null],
    ["corrected", "Naga"],
    ["removed", null],
  ])(
    "corrected into another's name, and %s after its file was downloaded: that file is refused, and no vehicle and no type moves",
    (answer, name) =>
      world(async (c, w) => {
        const car =
          answer === "removed"
            ? null
            : await vehicle(c, { make: zz, model: NAJA });
        await review(c, "naja", "corrected", { name: "Taipán 200" });
        const file = await download(c);
        await review(c, "naja", answer, { name });
        await expect(deploy(w, file!)).rejects.toThrow(REFUSED);
        if (await download(c)) await publish(w);
        await deploy(w);
        if (car) expect(await modelOf(c, car)).toBe(NAJA);
        expect((await offered(c, NAJA))?.name).toBe(
          answer === "removed" ? undefined : (name ?? "Naja Ñ"),
        );
        expect((await offered(c, TAIPAN))?.types).toEqual(["motorcycle"]);
      }),
  );

  it("corrected into another's name, and said so again after its file was downloaded, goes with that file", () =>
    world(async (c, w) => {
      await review(c, "naja", "corrected", { name: "Seguro" });
      const file = await download(c);
      await review(c, "naja", "undone");
      await review(c, "naja", "corrected", { name: "SEGURO" });
      await deploy(w, file!);
      expect(await nameOf(c, NAJA)).toBeUndefined();
      expect(await changes(c)).toEqual({});
    }));

  it("corrected, and undone after its file was downloaded, waits to have its name back", () =>
    world(async (c, w) => {
      await review(c, "naja", "corrected", { name: "Naga" });
      const file = await download(c);
      await review(c, "naja", "undone");
      await deploy(w, file!);
      expect(await nameOf(c, NAJA)).toMatchObject({
        name: "Naga",
        answer: "corrected",
        new_name: "Naja Ñ",
        waits: true,
      });
      // Undoing that keeps the name it has now.
      await review(c, "naja", "undone");
      expect(await changes(c)).toEqual({});
      expect((await names(c)).map((n) => n.name)).toEqual([
        "Naga",
        "Taipán 200",
      ]);
    }));

  it("corrected while a source brings the name it had, is not lost; right, it is that one's", () =>
    world(async (c, w) => {
      for (const text of ["uno", "dos"]) {
        await typed(c, text);
        await add(c, text, { text });
      }
      await publish(w);
      await review(c, `${zz}-uno-added`, "corrected", { name: "Uno 125" });
      await review(c, `${zz}-dos-added`, "right");
      for (const [id, name] of [
        ["uno", "UNO"],
        ["dos", "DOS"],
      ])
        w.base.models.push(model(id, name, ["motorcycle"], ["vpic"]));
      // The correction goes with the source's name, or the name corrected would be the source's.
      await expect(deploy(w)).rejects.toThrow(REFUSED);
      await publish(w);
      expect(await nameOf(c, `${zz}-dos-added`)).toBeUndefined();
      expect((await offered(c, `${zz}-uno-added`))?.name).toBe("Uno 125");
      expect((await offered(c, `${zz}-uno`))?.name).toBe("UNO");
    }));

  it("right, and of another name since by hand, keeps the hand's", () =>
    world(async (c, w) => {
      await review(c, "naja", "right");
      w.base.models[0].name = "Naja 125";
      await deploy(w);
      expect(await nameOf(c, NAJA)).toMatchObject({
        name: "Naja 125",
        answer: "right",
        waits: false,
      });
    }));
});

describe("a name matched", () => {
  const match = async (c: Client, offer = true) =>
    decide(c, (await group(c, "najita", "moped")).entry, {
      answer: "matched",
      model: NAJA,
      offer,
    });

  it("and offered for its type is published with its deploy", () =>
    world(async (c, w) => {
      await typed(c, "najita", "moped");
      await match(c);
      expect(await changes(c)).toEqual({
        offer: [{ model: NAJA, type: "moped" }],
      });
      await publish(w);
      expect(await group(c, "najita", "moped")).toMatchObject({
        answer: "matched",
        waits: false,
        applied: true,
      });
    }));

  it("is there no more once a deploy takes it out, and its group waits for an answer", () =>
    world(async (c, w) => {
      await typed(c, "najita", "moped");
      await match(c, false);
      await review(c, "naja", "removed");
      expect(await group(c, "najita", "moped")).toMatchObject({ answer: null });
      const file = await download(c);
      // The last answer over it counts: it stays.
      await match(c);
      expect(await nameOf(c, NAJA)).toMatchObject({ answer: null });
      expect(await changes(c)).toEqual({
        offer: [{ model: NAJA, type: "moped" }],
      });
      // The file from before is refused; the one downloaded again keeps both.
      await expect(deploy(w, file!)).rejects.toThrow(REFUSED);
      await publish(w);
      expect(await group(c, "najita", "moped")).toMatchObject({
        answer: "matched",
        applied: true,
      });
    }));

  it("joined to another since, is that one", () =>
    world(async (c, w) => {
      await typed(c, "najita", "moped");
      await match(c, false);
      await review(c, "naja", "corrected", { name: "Seguro" });
      await publish(w);
      expect(await group(c, "najita", "moped")).toMatchObject({
        answer: "matched",
        to_model_id: `${zz}-seguro`,
        to_model: "Seguro",
      });
    }));

  it("joined to another since, waits for an answer as soon as that other one is on its way out", () =>
    world(async (c, w) => {
      const own = await typed(c, "najita", "moped");
      await match(c);
      await review(c, "naja", "corrected", { name: "Taipán 200" });
      await publish(w);
      expect(await group(c, "najita", "moped")).toMatchObject({
        to_model_id: TAIPAN,
        applied: true,
      });
      // It moved to the name its own was joined to.
      expect(await modelOf(c, own)).toBe(TAIPAN);
      await typeAgain(c, own, "najita");
      await review(c, "taipan", "removed");
      expect(await group(c, "najita", "moped")).toMatchObject({
        answer: null,
        applied: false,
      });
      expect(
        await decide(c, (await group(c, "najita", "moped")).entry, {
          answer: "matched",
          model: `${zz}-seguro`,
        }),
      ).toHaveLength(1);
    }));
});

describe("what the dataset's own hand changes", () => {
  it("a name removed, kept by a vehicle, that it brings back is that vehicle's", () =>
    world(async (c, w) => {
      const own = await typed(c);
      await add(c, "Z 150");
      await publish(w);
      // Its vehicle has the name since, so no one removes it until its shop changes that.
      expect(await review(c, Z150, "removed")).toBe("MB053");
      await typeAgain(c, own, "z ciento");
      await review(c, Z150, "removed");
      const file = await download(c);
      const car = await vehicle(c, { make: zz, model: Z150 });
      await deploy(w, file!);
      expect(await modelOf(c, car)).toBe(Z150);
      w.base.models.push(model("z-150", "Z 150", ["quad"]));
      await deploy(w);
      expect(await modelOf(c, car)).toBe(`${zz}-z-150`);
      // Never for the type of the one removed.
      expect((await offered(c, `${zz}-z-150`))?.types).toEqual(["quad"]);
    }));

  it.each([
    ["corrected", "Naga"],
    ["right", null],
  ])(
    "a name merged keeps its merge, whatever was said of it (%s)",
    (answer, name) =>
      world(async (c, w) => {
        const car = await vehicle(c, { make: zz, model: NAJA });
        await review(c, "naja", "corrected", { name: "Naja 125" });
        await publish(w);
        await review(c, "naja", answer, { name });
        w.base.models = w.base.models.filter((m) => m.id !== NAJA);
        w.base.merges.models[NAJA] = TAIPAN;
        await deploy(w);
        expect(await modelOf(c, car)).toBe(TAIPAN);
        expect(await nameOf(c, NAJA)).toBeUndefined();
        expect(await changes(c)).toEqual({});
      }),
  );

  it("a name an answer took out, and merged since, takes its vehicle along", () =>
    world(async (c, w) => {
      await review(c, "naja", "removed");
      const file = await download(c);
      const car = await vehicle(c, { make: zz, model: NAJA });
      await deploy(w, file!);
      w.base.models = w.base.models.filter((m) => m.id !== NAJA);
      w.base.merges.models[NAJA] = TAIPAN;
      await deploy(w);
      expect(await modelOf(c, car)).toBe(TAIPAN);
    }));

  it("a name removed leaves, though an old file offered it, corrected it or took it out", () =>
    world(async (c, w) => {
      const own = await typed(c, "najita", "moped");
      await decide(c, (await group(c, "najita", "moped")).entry, {
        answer: "matched",
        model: NAJA,
        offer: true,
      });
      await review(c, "taipan", "removed");
      await publish(w);
      await typeAgain(c, own, "najita");
      await review(c, "naja", "corrected", { name: "Naga" });
      await publish(w);
      w.base.models = w.base.models.filter(
        (m) => m.id !== NAJA && m.id !== TAIPAN,
      );
      w.base.removed = [NAJA, TAIPAN];
      await deploy(w);
      expect(await offered(c, NAJA)).toBeUndefined();
      expect(await group(c, "najita", "moped")).toMatchObject({ answer: null });
    }));

  it("the first name of one corrected since, brought by a source, leaves that one's types with it", () =>
    world(async (c, w) => {
      await typed(c);
      await add(c, "Z 150");
      await publish(w);
      await typed(c, "z ciento", "moped");
      await decide(c, (await group(c, "z ciento", "moped")).entry, {
        answer: "matched",
        model: Z150,
        offer: true,
      });
      await publish(w);
      await review(c, Z150, "corrected", { name: "Z 200" });
      await publish(w);
      w.base.models.push(model("z150", "Z 150", ["quad"], ["vpic"]));
      await deploy(w);
      expect(await offered(c, Z150)).toEqual({
        name: "Z 200",
        types: ["moped", "motorcycle"],
      });
      expect((await offered(c, `${zz}-z150`))?.types).toEqual(["quad"]);
      expect(await group(c, "z ciento", "moped")).toMatchObject({
        applied: true,
      });
    }));
});

describe("the deploy", () => {
  it("is refused over answers its dataset does not hold", () =>
    world(async (c, w) => {
      await review(c, "naja", "corrected", { name: "Naga" });
      const first = await download(c);
      await review(c, "taipan", "corrected", { name: "Taipán 250" });
      const second = await download(c);
      expect(second?.after).toBe(first?.after);
      await deploy(w, first!);
      // The second one put in the first one's place, once that one was deployed.
      w.files = [];
      await expect(deploy(w, second!)).rejects.toThrow(
        /holds answers of Administración's this dataset does not/,
      );
      // Beside it, the build refuses.
      expect(applyFiles(w.base, [first!, second!]).problems).toHaveLength(1);
      // Downloaded again, it follows.
      w.files = [first!];
      expect((await download(c))?.after).toBe(first?.upto);
      await publish(w);
      expect((await names(c)).map((n) => n.name)).toEqual([
        "Naga",
        "Taipán 250",
      ]);
    }));

  it("of a dataset with answers another database never gave starts from its own", () =>
    world(async (c, w) => {
      const other = "00000000-0000-4000-8000-000000000001";
      await deploy(w, {
        after: null,
        upto: other,
        add: [],
        offer: [],
        rename: {},
        remove: [],
      });
      await review(c, "naja", "corrected", { name: "Naga" });
      expect((await download(c))?.after).toBe(other);
      await publish(w);
    }));
});

// Answers, downloads and deploys in an order of chance: a number that fails, fails again.
describe("whatever the order", () => {
  const chance = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const NAMES = ["Naja Ñ", "NAJA n", "Uno", "uno.", "Dos", "Seguro", "Tres"];
  const TYPES = ["motorcycle", "moped"];

  it.each([1, 2, 3])(
    "every answer is said while it waits, and is in the catalog after its deploy (%i)",
    (seed) =>
      world(async (c, w) => {
        const next = chance(seed);
        const one = <T>(list: readonly T[]) =>
          list[Math.floor(next() * list.length)];
        const typed = TYPES.flatMap((type) =>
          ["uno", "naja", "dos"].map((modelOther, i) =>
            i % 2
              ? { type, make: zz, modelOther }
              : { type, makeOther: `zonda ${zz}`, modelOther },
          ),
        );
        for (const car of typed) await vehicle(c, car);
        const mine = async () =>
          (await entries(c, "")).filter((e) =>
            String(e.make_id ?? e.make_other).includes(zz),
          );
        const said: string[] = [];
        const story = () => said.join("\n");
        let old: File | null = null;

        const answerGroup = async () => {
          const g = one(await mine());
          const listed = await names(c);
          const d = one([
            {
              answer: "added",
              makeName: one([MAKE, `Zonda ${zz}`, `zónda ${zz}`]),
              modelName: one(NAMES),
            },
            ...(listed.length
              ? [
                  {
                    answer: "matched",
                    model: one(listed).id,
                    offer: next() < 0.7,
                  },
                ]
              : []),
            { answer: "undone" },
          ]);
          const r = await decide(c, g.entry, d);
          said.push(`${g.type} ${g.model_other}: ${JSON.stringify(d)} ${r}`);
          if (typeof r === "string")
            return expect(["MB052", "MB054"], story()).toContain(r);
          const now = (await mine()).find((e) => e.entry === g.entry);
          expect(now?.answer, story()).toBe(
            d.answer === "undone" ? null : d.answer,
          );
        };
        const answerName = async () => {
          const list = await names(c);
          if (!list.length) return;
          const n = one(list);
          const answer = one(["right", "corrected", "removed", "undone"]);
          const name = answer === "corrected" ? one(NAMES) : null;
          const r = await review(c, n.id, answer, { name });
          said.push(`${n.id} «${n.name}»: ${answer} ${name} ${r}`);
          if (typeof r === "string")
            return expect(["MB052", "MB053", "MB055"], story()).toContain(r);
          const now = await nameOf(c, n.id);
          if (answer === "corrected") expect(now?.new_name, story()).toBe(name);
          if (answer === "removed")
            expect(now?.answer, story()).toBe("removed");
        };
        const useOne = async () => {
          const n = one(await names(c));
          if (!n) return;
          said.push(`a vehicle takes ${n.id}`);
          cars.push(
            await vehicle(c, {
              make: n.make_id as string,
              model: n.id,
              type: one((await offered(c, n.id))!.types),
            }),
          );
        };
        const cars: string[] = [];
        // Typed since the last deploy: the next one's.
        const late: string[] = [];
        /** «Ya se publicó» is true of every vehicle that had its text at the last deploy. */
        const honest = async () => {
          const { rows } = await c.query(
            `SELECT md5(concat_ws('|', v.type::text, coalesce(v.make_id, ''), app.catalog_key(v.make_other), app.catalog_key(v.model_other)))::uuid AS entry
             FROM vehicles v WHERE v.shop_id = $1 AND (v.make_other IS NOT NULL OR v.model_other IS NOT NULL) AND v.id <> ALL ($2)`,
            [people.shop.shopId, late],
          );
          const left = new Set(rows.map((r) => r.entry));
          expect(
            (await mine()).filter((e) => e.moved && left.has(e.entry)),
            story(),
          ).toEqual([]);
        };
        /** One deploy, and what must hold after any: a vehicle moves only to the name said of its own, a published answer stays, and no name has a type nobody gave it. */
        const load = async (...files: File[]) => {
          const over = await names(c);
          const kept = (await mine()).filter((e) => e.applied);
          const had = await Promise.all(cars.map((id) => modelOf(c, id)));
          const called = new Map<string, string>();
          for (const id of new Set(had)) {
            const { rows } = await c.query(
              "SELECT name FROM vehicle_models WHERE id = $1",
              [id],
            );
            called.set(id!, rows[0].name);
          }
          await deploy(w, ...files).catch((e: Error) => {
            throw new Error(`${e.message}\n${story()}`);
          });
          const built = applyFiles(w.base, w.files);
          const hand = w.base.merges.models;
          for (const [i, id] of had.entries()) {
            const now = await modelOf(c, cars[i]);
            if (now === id) continue;
            if (hand[id!]) {
              expect(now, story()).toBe(built.merges.models[id!]);
              continue;
            }
            const said = over.find((n) => n.id === id);
            const name = built.models.find((m) => m.id === now)?.name;
            expect(fold(name ?? ""), story()).toBe(
              fold(String(said?.new_name ?? called.get(id!))),
            );
          }
          const after = await mine();
          late.length = 0;
          const gone = [
            ...(w.base.removed ?? []),
            ...files.flatMap((f) => f.remove),
            ...(await names(c))
              .filter((n) => n.answer === "removed")
              .map((n) => n.id),
          ];
          for (const e of kept) {
            const to = String(e.to_model_id);
            if ([to, built.merges.models[to]].some((id) => gone.includes(id)))
              continue;
            expect(
              after.find((x) => x.entry === e.entry),
              story(),
            ).toMatchObject({ answer: e.answer, applied: true });
          }
          for (const m of built.models) {
            const ids = [m.id, ...Object.keys(built.merges.models)].filter(
              (id) => id === m.id || built.merges.models[id] === m.id,
            );
            const given = [
              ...w.base.models
                .filter((x) => ids.includes(x.id))
                .flatMap((x) => x.types),
              ...w.files
                .flatMap((f) => [
                  ...f.add.filter((a) => ids.includes(a.id)),
                  ...f.offer.filter((o) => ids.includes(o.model)),
                ])
                .map((x) => x.type),
            ];
            expect(given, `${m.id}\n${story()}`).toEqual(
              expect.arrayContaining(m.types),
            );
          }
        };
        const deployOne = async () => {
          const newest = await download(c);
          let f = old && old.after === newest?.after ? old : newest;
          old = null;
          if (!f || !newest) return;
          // One from before is refused over a name answered again; the newest always goes.
          if (f !== newest) {
            said.push(`try ${JSON.stringify(f)}`);
            const files = w.files;
            await c.query("SAVEPOINT tried");
            const refused = await deploy(w, f).then(
              () => false,
              (e: Error) => {
                expect(e.message, story()).toMatch(REFUSED);
                return true;
              },
            );
            await c.query("ROLLBACK TO SAVEPOINT tried");
            w.files = files;
            if (refused) f = newest;
          }
          said.push(`deploy ${JSON.stringify(f)}`);
          const [before, over] = [await mine(), await names(c)];
          const { rows } = await c.query(
            "SELECT seq FROM vehicle_catalog_decisions WHERE id = $1",
            [f.upto],
          );
          await load(f);
          const [after, left] = [await mine(), await names(c)];
          const joined = applyFiles(w.base, w.files).merges.models;
          if (f === newest) expect(await changes(c), story()).toEqual({});
          for (const e of before.filter((x) => x.waits)) {
            const now = after.find((x) => x.entry === e.entry);
            if (e.answer === "matched" && f !== newest) continue;
            expect(now, story()).toMatchObject({ answer: e.answer });
            if (e.seq <= rows[0].seq) expect(now?.moved, story()).toBe(true);
            else expect(now?.waits || now?.moved, story()).toBe(true);
          }
          for (const n of over.filter((x) => x.waits)) {
            const now = left.find((x) => x.id === n.id);
            const wanted = n.new_name ?? n.name;
            if (n.answer === "removed")
              expect(now?.waits ? now.answer : "removed", story()).toBe(
                now && f === newest ? "out" : "removed",
              );
            else if (now)
              expect(now.waits ? (now.new_name ?? now.name) : now.name).toBe(
                wanted,
              );
            else expect(Object.keys(joined), story()).toContain(n.id);
          }
        };

        // A deploy of the sources' alone: a name they confirm, which the answers may have added or left behind.
        const bring = async () => {
          const name = one(NAMES);
          const id = fold(name);
          if (w.base.models.some((m) => fold(m.name) === id)) return;
          said.push(`a source brings ${name}`);
          w.base.models.push(model(id, name, [one(TYPES)], ["vpic"]));
          await byItself();
        };
        // The dataset's own hand merges a name into another, or removes one no vehicle has.
        const byHand = async () => {
          const [from, into] = [one(w.base.models), one(w.base.models)];
          const { models, merges } = applyFiles(w.base, w.files);
          // Never into one that is out, nor one others were joined to.
          if (
            from === into ||
            !models.some((m) => m.id === into.id) ||
            Object.values(merges.models).includes(from.id)
          )
            return;
          const has = await Promise.all(cars.map((id) => modelOf(c, id)));
          const used = has.includes(from.id);
          w.base.models = w.base.models.filter((m) => m !== from);
          if (used || next() < 0.7) w.base.merges.models[from.id] = into.id;
          else w.base.removed = [...(w.base.removed ?? []), from.id];
          said.push(
            `by hand, ${from.id} into ${w.base.merges.models[from.id]}`,
          );
          await byItself();
        };
        /** The dataset's own change alone, or with what waits when it would take out a name answered again. */
        const byItself = async () => {
          try {
            await load();
          } catch (e) {
            expect((e as Error).message).toMatch(REFUSED);
            said.push("refused alone");
            const f = await download(c);
            expect(f, story()).not.toBeNull();
            await load(f!);
          }
          old = null;
        };

        for (let step = 0; step < 45; step++) {
          const dice = next();
          if (dice < 0.4) await answerGroup();
          else if (dice < 0.7) await answerName();
          else if (dice < 0.8) old = (await download(c)) ?? old;
          else if (dice < 0.83) await useOne();
          else if (dice < 0.85) late.push(await vehicle(c, one(typed)));
          else if (dice < 0.87) await bring();
          else if (dice < 0.89) await byHand();
          else await deployOne();
          await honest();
        }
        await deployOne();
        await honest();
        expect(w.files.length).toBeGreaterThan(1);
      }),
    60_000,
  );
});

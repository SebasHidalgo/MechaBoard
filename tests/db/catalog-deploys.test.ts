import { describe, expect, it } from "vitest";
import { applyFiles } from "../../tools/catalog/decisions.mjs";
import { fold } from "../../tools/catalog/inputs.mjs";
import { catalogWorld, type File, type World } from "./support/catalog";

// Administración's answers over several deploys: the file, the build and the load, each one's own (docs/f2.md, "The catalog's decisions").

const {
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
  offered,
} = catalogWorld("deploys");
const NAJA = `${zz}-naja`;
const TAIPAN = `${zz}-taipan`;
const Z150 = `${zz}-z150-added`;
type Client = World["c"];

/** Downloads what waits and deploys it, as Guillermo does. */
const publish = async (w: World) => {
  const file = await download(w.c);
  expect(file).not.toBeNull();
  await deploy(w, file!);
  expect(await changes(w.c)).toEqual({});
};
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
      await typed(c);
      await add(c, "Z 150");
      await publish(w);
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
      const { rows } = await c.query(
        "SELECT d.id, d.name FROM vehicles v JOIN vehicle_models d ON d.id = v.model_id WHERE v.id = $1",
        [car],
      );
      expect(rows).toEqual([{ id: `${zz}-najan-added`, name: "naja ñ" }]);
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
      const has = await c.query("SELECT model_id FROM vehicles WHERE id = $1", [
        car,
      ]);
      expect(has.rows).toEqual([{ model_id: TAIPAN }]);
      await review(c, "taipan", "corrected", { name: "Taipán 250" });
      await publish(w);
      expect((await names(c)).map((n) => n.name)).toEqual(["Taipán 250"]);
      await c.query("DELETE FROM vehicles WHERE id = $1", [car]);
      await review(c, "taipan", "removed");
      await publish(w);
      expect(await names(c)).toEqual([]);
    }));

  it.each([
    ["undone", null, "Naja Ñ"],
    ["right", null, "Naja Ñ"],
    ["corrected", "Naga", "Naga"],
  ])(
    "removed, and %s after its file was downloaded, is said to come back, and does",
    (answer, name, back) =>
      world(async (c, w) => {
        await review(c, "naja", "removed");
        const file = await download(c);
        await review(c, "naja", answer, { name });
        await deploy(w, file!);
        expect(await offered(c, NAJA)).toBeUndefined();
        expect(await nameOf(c, NAJA)).toMatchObject({
          make_id: zz,
          make: MAKE,
          name: "Naja Ñ",
          answer: answer === "undone" ? null : answer,
          new_name: name,
          used: false,
          waits: true,
          back: true,
        });
        expect(await changes(c)).toEqual({ rename: { [NAJA]: back } });
        await publish(w);
        expect(await offered(c, NAJA)).toEqual({
          name: back,
          types: ["motorcycle"],
        });
      }),
  );

  it("on its way back can be corrected, or left out", () =>
    world(async (c, w) => {
      await review(c, "naja", "removed");
      const file = await download(c);
      await review(c, "naja", "undone");
      await deploy(w, file!);
      expect(await review(c, "naja", "undone")).toBe("MB052");
      await review(c, "naja", "corrected", { name: "Naga" });
      expect(await changes(c)).toEqual({ rename: { [NAJA]: "Naga" } });
      await review(c, "naja", "removed");
      expect(await nameOf(c, NAJA)).toBeUndefined();
      expect(await changes(c)).toEqual({});
    }));

  it("corrected, and undone after its file was downloaded, waits to have its name back, joined to another or not", () =>
    world(async (c, w) => {
      await review(c, "naja", "corrected", { name: "Naga" });
      await review(c, "taipan", "corrected", { name: "Seguro" });
      const file = await download(c);
      await review(c, "naja", "undone");
      await review(c, "taipan", "undone");
      await deploy(w, file!);
      expect(await nameOf(c, NAJA)).toMatchObject({
        name: "Naga",
        answer: "corrected",
        new_name: "Naja Ñ",
        waits: true,
        back: false,
      });
      expect(await nameOf(c, TAIPAN)).toMatchObject({
        name: "Taipán 200",
        answer: null,
        back: true,
      });
      // Undoing that keeps the name it has now.
      await review(c, "naja", "undone");
      expect(await changes(c)).toEqual({
        rename: { [TAIPAN]: "Taipán 200" },
      });
      await publish(w);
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
      await deploy(w);
      expect(await nameOf(c, `${zz}-uno-added`)).toMatchObject({
        name: "uno",
        new_name: "Uno 125",
        waits: true,
        back: true,
      });
      expect(await nameOf(c, `${zz}-dos-added`)).toBeUndefined();
      await publish(w);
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
      // But the file had gone out before.
      await deploy(w, file!);
      expect(await group(c, "najita", "moped")).toMatchObject({
        answer: null,
        waits: false,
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
        for (const type of TYPES)
          for (const [i, modelOther] of ["uno", "naja", "dos"].entries())
            await vehicle(
              c,
              i % 2
                ? { type, make: zz, modelOther }
                : { type, makeOther: `zonda ${zz}`, modelOther },
            );
        const mine = async () =>
          (await entries(c, "")).filter((e) =>
            String(e.make_id ?? e.make_other).includes(zz),
          );
        const said: string[] = [];
        const story = () => said.join("\n");
        let old: File | null = null;

        const answerGroup = async () => {
          const g = one(await mine());
          const listed = (await names(c)).filter((n) => !n.back);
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
            expect(now?.answer, story()).toBe(n.back ? undefined : "removed");
        };
        const useOne = async () => {
          const n = one((await names(c)).filter((x) => !x.back));
          if (!n) return;
          said.push(`a vehicle takes ${n.id}`);
          await vehicle(c, {
            make: n.make_id as string,
            model: n.id,
            type: one((await offered(c, n.id))!.types),
          });
        };
        const deployOne = async () => {
          const newest = await download(c);
          const f = old && old.after === newest?.after ? old : newest;
          old = null;
          if (!f || !newest) return;
          said.push(`deploy ${JSON.stringify(f)}`);
          const [before, over] = [await mine(), await names(c)];
          const { rows } = await c.query(
            "SELECT seq FROM vehicle_catalog_decisions WHERE id = $1",
            [f.upto],
          );
          await deploy(w, f).catch((e: Error) => {
            throw new Error(`${e.message}\n${story()}`);
          });
          const [after, left] = [await mine(), await names(c)];
          const joined = applyFiles(w.base, w.files).merges.models;
          if (f === newest) expect(await changes(c), story()).toEqual({});
          for (const e of before.filter((x) => x.waits)) {
            const now = after.find((x) => x.entry === e.entry);
            if (e.answer === "matched" && f !== newest) continue;
            expect(now, story()).toMatchObject({ answer: e.answer });
            if (e.seq <= rows[0].seq) expect(now?.applied, story()).toBe(true);
            else expect(now?.waits || now?.applied, story()).toBe(true);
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
          const over = (await names(c)).filter(
            (n) => n.answer === "corrected" && n.waits,
          );
          await deploy(w).catch((e: Error) => {
            throw new Error(`${e.message}\n${story()}`);
          });
          const left = await names(c);
          for (const n of over) {
            const now = left.find((x) => x.id === n.id);
            if (now) expect(now.new_name, story()).toBe(n.new_name);
            else expect(fold(String(n.new_name)), story()).toBe(id);
          }
        };

        for (let step = 0; step < 45; step++) {
          const dice = next();
          if (dice < 0.4) await answerGroup();
          else if (dice < 0.7) await answerName();
          else if (dice < 0.8) old = (await download(c)) ?? old;
          else if (dice < 0.84) await useOne();
          else if (dice < 0.87) await bring();
          else await deployOne();
        }
        await deployOne();
        expect(w.files.length).toBeGreaterThan(1);
      }),
    60_000,
  );
});

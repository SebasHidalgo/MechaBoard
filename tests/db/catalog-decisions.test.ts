import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { catalogWorld } from "./support/catalog";
import { account, as } from "./support/contexts";

// What the shops typed, and the names no second source confirms, decided by the platform's admin (docs/f2.md, "The catalog"); what several deploys make of it, in catalog-deploys.test.ts.

const {
  zz,
  key,
  MAKE,
  people,
  op,
  world,
  vehicle,
  entries,
  names,
  nameOf,
  decide,
  review,
  download,
  changes,
  trail,
} = catalogWorld("decide");
const NAJA = `${zz}-naja`;

describe("only the platform's admin decides", () => {
  const CALLS = [
    "SELECT * FROM app.catalog_entries()",
    "SELECT * FROM app.catalog_names()",
    "SELECT * FROM app.catalog_makes()",
    "SELECT * FROM app.catalog_matches('hilux', 'pickup')",
    "SELECT app.catalog_entry_decide(gen_random_uuid(), 0, 'set_aside', NULL, NULL, NULL, NULL, false)",
    "SELECT app.catalog_name_decide('toyota-hilux', 0, 'right', NULL)",
    "SELECT app.catalog_decided()",
    "SELECT * FROM vehicle_catalog_decisions",
  ];
  it.each([
    "app_user",
    "app_self",
    "app_pilot",
    "app_form",
    "app_job",
    "app_guest",
    "app_catalog",
    "mechaboard_runtime",
  ])("%s can call or read none of it", async (role) => {
    for (const sql of CALLS)
      expect(await as(role, { person: people.me, aal: "aal2" }, sql), sql).toBe(
        "42501",
      );
  });

  it("the operator's role writes no decision and no catalog row by hand", async () => {
    for (const sql of [
      "INSERT INTO vehicle_catalog_decisions (answer, model_id) VALUES ('right', 'toyota-hilux')",
      "UPDATE vehicle_catalog_decisions SET was = 'otro'",
      "DELETE FROM vehicle_catalog_decisions",
      "SELECT * FROM vehicle_catalog_misses",
      "SELECT id FROM vehicles",
      "UPDATE vehicle_models SET name = 'x' WHERE id = 'toyota-hilux'",
      "INSERT INTO vehicle_makes (id, name) VALUES ('zz', 'zz')",
      "UPDATE vehicle_catalog_state SET version = 'x'",
      "SELECT decided FROM vehicle_catalog_state",
    ])
      expect(
        await as("app_operator", { person: people.me, aal: "aal2" }, sql),
        sql,
      ).toBe("42501");
  });

  it("a listed admin without the second factor, and a person not listed, see nothing and decide nothing", () =>
    world(async (c) => {
      await vehicle(c, { makeOther: `Zonda ${zz}`, modelOther: "150" });
      const [g] = await entries(c, zz);
      await decide(c, g.entry, {
        answer: "added",
        makeName: MAKE,
        modelName: "Z",
      });
      const [{ seq }] = await entries(c, zz);
      const other = await account(`${randomUUID()}@prueba.cr`, { name: "Ñ" });
      for (const who of [
        { person: people.me, aal: "aal1" },
        { person: people.me, aal: "" },
        { person: other, aal: "aal2" },
        { person: people.shop.ctx.owner.profileId, aal: "aal2" },
      ]) {
        for (const read of [
          "app.catalog_entries()",
          "app.catalog_names()",
          "app.catalog_makes()",
          "app.catalog_matches('hilux', 'pickup')",
          "vehicle_catalog_decisions",
        ])
          expect(await op(c, `SELECT * FROM ${read}`, [], who), read).toEqual(
            [],
          );
        expect(
          await decide(c, g.entry, { answer: "undone", shown: seq }, who),
        ).toBe("MB003");
        expect(await review(c, "naja", "right", { shown: 0, ...who })).toBe(
          "MB003",
        );
        expect(
          await op(c, "SELECT app.catalog_decided() AS file", [], who),
        ).toEqual([{ file: null }]);
      }
    }));
});

describe("what the shops typed", () => {
  it("is grouped by type and by the text, whatever its case, accents or signs, with how often and never where or when", () =>
    world(async (c) => {
      for (const [makeOther, modelOther] of [
        [`Zónda ${zz}`, "Moto-150"],
        [`ZONDA ${zz}`, "moto 150"],
        [`Zónda ${zz}`, "Moto-150"],
        [`Zónda ${zz}`, "Moto 200"],
      ])
        await vehicle(c, { makeOther, modelOther });
      await vehicle(c, {
        type: "moped",
        makeOther: `Zónda ${zz}`,
        modelOther: "Moto-150",
      });
      const list = await entries(c, zz);
      expect(
        list.map((g) => [g.type, g.make_other, g.model_other, g.seen]),
      ).toEqual([
        ["motorcycle", `Zónda ${zz}`, "Moto-150", 3],
        ["motorcycle", `Zónda ${zz}`, "Moto 200", 1],
        ["moped", `Zónda ${zz}`, "Moto-150", 1],
      ]);
      expect(Object.keys(list[0]).sort()).toEqual([
        "answer",
        "applied",
        "entry",
        "make",
        "make_id",
        "make_other",
        "model_other",
        "moved",
        "offered",
        "seen",
        "seq",
        "to_make",
        "to_make_id",
        "to_model",
        "to_model_id",
        "type",
        "waits",
      ]);
    }));

  it("added as a new make, or a model of one: said once more is refused, undone it waits again", () =>
    world(async (c) => {
      await vehicle(c, { makeOther: `Zonda ${zz}`, modelOther: "150" });
      await vehicle(c, { make: zz, modelOther: "Mamba" });
      const [zonda] = await entries(c, `Zonda ${zz}`);
      const [mamba] = await entries(c, "Mamba");
      expect(
        await decide(c, zonda.entry, {
          answer: "added",
          makeName: `  Zonda   ${zz} `,
          modelName: "Z 150",
        }),
      ).toHaveLength(1);
      // A make the catalog has, whatever its spelling, is that one.
      await decide(c, mamba.entry, {
        answer: "added",
        makeName: `MARCA-${zz}`,
        modelName: "Mamba",
      });
      expect((await entries(c, `Zonda ${zz}`))[0]).toMatchObject({
        answer: "added",
        to_make: `Zonda ${zz}`,
        to_make_id: `zonda${key}`,
        to_model: "Z 150",
        to_model_id: `zonda${key}-z150-added`,
        waits: true,
        applied: false,
      });
      expect((await entries(c, "Mamba"))[0]).toMatchObject({
        answer: "added",
        to_make: MAKE,
        to_make_id: zz,
      });
      // The page a second tab left open still shows it undecided.
      expect(
        await decide(c, zonda.entry, { answer: "set_aside", shown: 0 }),
      ).toBe("MB052");
      await decide(c, zonda.entry, { answer: "undone" });
      expect((await entries(c, `Zonda ${zz}`))[0]).toMatchObject({
        answer: null,
        to_make: null,
      });
      expect(await trail(c)).toEqual([
        {
          answer: "added",
          was: `Zonda ${zz} 150`,
          make_name: `Zonda ${zz}`,
          model_name: "Z 150",
          actor_id: people.me,
        },
        {
          answer: "added",
          was: `${MAKE} Mamba`,
          make_name: MAKE,
          model_name: "Mamba",
          actor_id: people.me,
        },
        {
          answer: "undone",
          was: `Zonda ${zz} 150`,
          make_name: null,
          model_name: null,
          actor_id: people.me,
        },
      ]);
    }));

  it("already in the catalog, whatever its spelling, is matched and not added", () =>
    world(async (c) => {
      await vehicle(c, { makeOther: `marca ${zz}`, modelOther: "najaa" });
      const [g] = await entries(c, "najaa");
      expect(
        await decide(c, g.entry, {
          answer: "added",
          makeName: `MARCA-${zz}`,
          modelName: "naja n",
        }),
      ).toBe("MB054");
      await decide(c, g.entry, { answer: "matched", model: NAJA });
      expect((await entries(c, "najaa"))[0]).toMatchObject({
        answer: "matched",
        to_make: MAKE,
        to_model: "Naja Ñ",
        offered: false,
        // The deploy that publishes it moves its vehicles.
        waits: true,
        moved: false,
        applied: false,
      });
    }));

  it("matched to a model its type does not have, it can be offered for it; to one that has it, there is nothing to offer", () =>
    world(async (c) => {
      for (const type of ["moped", "motorcycle"]) {
        await vehicle(c, { type, make: zz, modelOther: "najita" });
        const [g] = (await entries(c, "najita")).filter((e) => e.type === type);
        await decide(c, g.entry, {
          answer: "matched",
          model: NAJA,
          offer: true,
        });
      }
      expect(
        (await entries(c, "najita")).map((e) => [e.type, e.offered, e.waits]),
      ).toEqual([
        ["motorcycle", false, true],
        ["moped", true, true],
      ]);
      // The file offers it for the type that lacks it alone, and names none a vehicle moves to.
      expect(await changes(c)).toEqual({
        offer: [{ model: NAJA, type: "moped" }],
      });
    }));

  it("only a make typed alone is matched to a make", () =>
    world(async (c) => {
      await vehicle(c, { makeOther: `Marka ${zz}` });
      await vehicle(c, { makeOther: `Marka ${zz}`, modelOther: "Naja" });
      const both = await entries(c, `Marka ${zz}`);
      const alone = both.find((g) => !g.model_other)!;
      const whole = both.find((g) => g.model_other)!;
      expect(
        await decide(c, whole.entry, { answer: "matched", make: zz }),
      ).toBe("MB055");
      await decide(c, alone.entry, { answer: "matched", make: zz });
      expect(
        (await entries(c, `Marka ${zz}`)).find((g) => !g.model_other),
      ).toMatchObject({ answer: "matched", to_make: MAKE, to_model: null });
    }));

  it("answered over a page from before its name was removed and taken back is refused", () =>
    world(async (c) => {
      await vehicle(c, { make: zz, modelOther: "najita" });
      const [{ entry }] = await entries(c, "najita");
      await decide(c, entry, { answer: "matched", model: NAJA });
      const [{ seq }] = await entries(c, "najita");
      await review(c, "naja", "removed");
      expect((await entries(c, "najita"))[0].answer).toBeNull();
      await review(c, "naja", "undone");
      expect((await entries(c, "najita"))[0].answer).toBe("matched");
      expect(await decide(c, entry, { answer: "undone", shown: seq })).toBe(
        "MB052",
      );
    }));

  it.each([
    ["no such group", { answer: "set_aside" }, randomUUID(), "MB052"],
    ["no model's name", { answer: "added", makeName: "Toyota" }, null, "MB055"],
    [
      "a name of signs alone",
      { answer: "added", makeName: "Toyota", modelName: "¡!" },
      null,
      "MB055",
    ],
    [
      "a name past 60",
      { answer: "added", makeName: "Toyota", modelName: "a".repeat(61) },
      null,
      "MB055",
    ],
    ["no make", { answer: "added", modelName: "X1" }, null, "MB056"],
    [
      "a make in no letter the catalog reads",
      { answer: "added", makeName: "长城", modelName: "X1" },
      null,
      "MB056",
    ],
    [
      "a make chosen by its id",
      { answer: "added", make: "toyota", modelName: "X1" },
      null,
      "MB055",
    ],
    [
      "a model that is gone",
      { answer: "matched", model: "no-existe" },
      null,
      "MB052",
    ],
    [
      "a make that is gone",
      { answer: "matched", make: "no-existe" },
      null,
      "MB055",
    ],
    [
      "both a make and a model",
      { answer: "matched", make: "toyota", model: "toyota-hilux" },
      null,
      "MB055",
    ],
    ["neither", { answer: "matched" }, null, "MB055"],
    ["an answer of the names'", { answer: "right" }, null, "MB055"],
    ["nothing to undo", { answer: "undone" }, null, "MB052"],
    [
      "an answer that does not say what its page showed",
      { answer: "set_aside", shown: null },
      null,
      "MB052",
    ],
  ] as const)("%s is refused", (_, d, entry, code) =>
    world(async (c) => {
      await vehicle(c, { makeOther: `Nada ${zz}`, modelOther: "X" });
      const [g] = await entries(c, `Nada ${zz}`);
      expect(await decide(c, entry ?? g.entry, d)).toBe(code);
      expect(await trail(c)).toEqual([]);
    }),
  );

  it("one from before the types is matched or set aside, never added", () =>
    world(async (c) => {
      await c.query(
        "INSERT INTO vehicle_catalog_misses (key, make_other, model_other, seen) VALUES ($1, $1, 'vieja', 4)",
        [`Vieja ${zz}`],
      );
      const [g] = await entries(c, `Vieja ${zz}`);
      expect(g).toMatchObject({ type: null, seen: 4 });
      expect(
        await decide(c, g.entry, {
          answer: "added",
          makeName: MAKE,
          modelName: "Vieja",
        }),
      ).toBe("MB055");
      expect(await decide(c, g.entry, { answer: "set_aside" })).toHaveLength(1);
    }));

  it("names as long as the catalog takes give an id it takes, each its own", () =>
    world(async (c) => {
      const long = `${zz} ${"x".repeat(60)}`.slice(0, 60);
      for (const modelOther of ["uno", "dos"]) {
        await vehicle(c, { makeOther: `Larga ${zz}`, modelOther });
        const g = (await entries(c, modelOther)).at(-1)!;
        await decide(c, g.entry, {
          answer: "added",
          makeName: long,
          modelName: `${"y".repeat(57)} ${modelOther.slice(0, 1)}`,
        });
      }
      const ids = (await entries(c, `Larga ${zz}`)).map((g) =>
        String(g.to_model_id),
      );
      expect(new Set(ids).size).toBe(2);
      for (const id of ids) {
        expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        expect(id.length).toBeLessThanOrEqual(120);
      }
    }));

  it("the closest names come first, and say whether the type offers them", () =>
    world(async (c) => {
      const near = () =>
        op(c, "SELECT * FROM app.catalog_matches($1, 'moped')", [
          `marca ${zz} najaa`,
        ]);
      expect((await near())[0]).toEqual({
        make_id: zz,
        make: MAKE,
        model_id: NAJA,
        model: "Naja Ñ",
        offered: false,
        types: `{${(await c.query("SELECT type FROM vehicle_model_types WHERE model_id = $1 ORDER BY type", [NAJA])).rows.map((t) => t.type)}}`,
      });
      const [hilux] = await op(
        c,
        "SELECT * FROM app.catalog_matches('toyta hilux', 'pickup')",
      );
      expect(hilux).toMatchObject({ model_id: "toyota-hilux", offered: true });
      expect(
        await op(c, "SELECT * FROM app.catalog_matches('¡!', 'pickup')"),
      ).toEqual([]);
      // One kept for a vehicle alone is no name of the catalog, nor is a make of only those.
      await c.query(
        "DELETE FROM vehicle_model_types WHERE model_id LIKE $1 || '-%'",
        [zz],
      );
      expect(
        ((await near()) as { make_id: string }[]).filter(
          (m) => m.make_id === zz,
        ),
      ).toEqual([]);
      expect(
        await op(c, "SELECT * FROM app.catalog_makes() WHERE id = $1", [zz]),
      ).toEqual([]);
    }));
});

describe("the names no second source confirms", () => {
  it("are listed with their make, whether it has a confirmed one, and whether a vehicle uses them", () =>
    world(async (c) => {
      await vehicle(c, { make: zz, model: `${zz}-taipan` });
      expect(await names(c)).toEqual([
        {
          id: NAJA,
          make_id: zz,
          make: MAKE,
          name: "Naja Ñ",
          known: true,
          used: false,
          seq: null,
          answer: null,
          new_name: null,
          waits: false,
        },
        expect.objectContaining({ name: "Taipán 200", used: true }),
      ]);
    }));

  it("take «Está bien», «Corregir» and «Quitar», each changed or undone until a deploy", () =>
    world(async (c) => {
      await review(c, "naja", "right");
      expect(await changes(c)).toEqual({});
      await review(c, "naja", "corrected", { name: " Naga  Ñ " });
      expect(await nameOf(c, NAJA)).toMatchObject({
        answer: "corrected",
        name: "Naja Ñ",
        new_name: "Naga Ñ",
        waits: true,
      });
      expect(await changes(c)).toEqual({ rename: { [NAJA]: "Naga Ñ" } });
      await review(c, "naja", "removed");
      expect(await nameOf(c, NAJA)).toMatchObject({
        answer: "removed",
        waits: true,
      });
      expect(await changes(c)).toEqual({ remove: [NAJA] });
      await review(c, "naja", "undone");
      expect(await nameOf(c, NAJA)).toMatchObject({
        answer: null,
        waits: false,
      });
      expect(await changes(c)).toEqual({});
      expect(
        (await trail(c)).map((t) => [t.answer, t.was, t.model_name]),
      ).toEqual([
        ["right", "Naja Ñ", null],
        ["corrected", "Naja Ñ", "Naga Ñ"],
        ["removed", "Naja Ñ", null],
        ["undone", "Naja Ñ", null],
      ]);
      // A deploy confirmed it meanwhile: the page left open is late.
      await c.query(
        "UPDATE vehicle_models SET unconfirmed = false WHERE id = $1",
        [NAJA],
      );
      expect(await review(c, "naja", "right")).toBe("MB052");
    }));

  it("one a vehicle uses is not removed, and can be corrected", () =>
    world(async (c) => {
      await vehicle(c, { make: zz, model: `${zz}-taipan` });
      expect(await review(c, "taipan", "removed")).toBe("MB053");
      expect(
        await review(c, "taipan", "corrected", { name: "Taipán 250" }),
      ).toHaveLength(1);
      expect(await trail(c)).toHaveLength(1);
    }));

  it.each([
    ["no name", "corrected", null, "MB055"],
    ["the very same name", "corrected", "Naja Ñ", "MB055"],
    ["a name past 60", "corrected", "a".repeat(61), "MB055"],
    ["an answer of the typed ones'", "added", null, "MB055"],
    ["nothing to undo", "undone", null, "MB052"],
  ])("%s is refused", (_, answer, name, code) =>
    world(async (c) => {
      expect(await review(c, "naja", answer, { name })).toBe(code);
    }),
  );

  it("a page left open while another tab answered is refused", () =>
    world(async (c) => {
      await review(c, "naja", "right");
      for (const shown of [0, null])
        expect(await review(c, "naja", "removed", { shown })).toBe("MB052");
    }));

  it("one without a type is out already: a vehicle alone keeps it", () =>
    world(async (c) => {
      await c.query("DELETE FROM vehicle_model_types WHERE model_id = $1", [
        NAJA,
      ]);
      expect((await names(c)).map((n) => n.name)).toEqual(["Taipán 200"]);
      expect(await review(c, "naja", "right")).toBe("MB052");
    }));

  it("a make is known by a name it still offers, not by one it keeps for a vehicle", () =>
    world(async (c) => {
      await c.query("DELETE FROM vehicle_model_types WHERE model_id = $1", [
        `${zz}-seguro`,
      ]);
      expect((await names(c)).map((n) => n.known)).toEqual([false, false]);
    }));

  it("the people the trail names are named, and no one else", () =>
    world(async (c) => {
      const other = await account(`${randomUUID()}@prueba.cr`, { name: "Ñ" });
      const named = () =>
        op(c, "SELECT * FROM app.admin_names($1)", [[people.me, other]]);
      expect(await named()).toEqual([]);
      await review(c, "naja", "right");
      expect(await named()).toEqual([{ id: people.me, name: "Guillermo Ñ" }]);
    }));
});

describe("what the build takes", () => {
  it("is nothing until something waits, and then what waits alone: names of vehicles, never what was typed, by whom or when", () =>
    world(async (c) => {
      await vehicle(c, { makeOther: `Zonda ${zz}`, modelOther: "escrito" });
      const [g] = await entries(c, "escrito");
      await review(c, "taipan", "right");
      await decide(c, g.entry, { answer: "set_aside" });
      expect(await download(c)).toBeNull();
      await decide(c, g.entry, {
        answer: "added",
        makeName: `Zonda ${zz}`,
        modelName: "Z 150",
      });
      await review(c, "naja", "removed");
      const last = await c.query(
        "SELECT id FROM vehicle_catalog_decisions ORDER BY seq DESC LIMIT 1",
      );
      expect(await download(c)).toEqual({
        after: null,
        upto: last.rows[0].id,
        add: [
          {
            id: `zonda${key}-z150-added`,
            type: "motorcycle",
            makeId: `zonda${key}`,
            make: `Zonda ${zz}`,
            model: "Z 150",
          },
        ],
        offer: [],
        rename: {},
        remove: [NAJA],
      });
    }));
});

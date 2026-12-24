import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { account, admin, as, cleanUp } from "./support/contexts";
import { rollback } from "./support/rollback";
import { teamShop } from "./support/team";
import { mobile, plateOf } from "../support/unique";

// What the shops typed, and the names no second source confirms, decided by the platform's admin (docs/f2.md, "The catalog"); each test in a transaction it rolls back.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const zz = `zz-decide-${randomUUID().slice(0, 8)}`;
const MAKE = `Marca ${zz}`;
let shop: Awaited<ReturnType<typeof teamShop>>;
let me: string;

beforeAll(async () => {
  shop = await teamShop("decidir el catálogo");
  me = await admin();
});
afterAll(async () => {
  await shop.cleanUp();
  await db.end();
  await cleanUp();
});

type Row = Record<string, unknown>;
/** The operator's context inside the test's own transaction: the rows, or the refusal's code. */
async function op(
  c: pg.PoolClient,
  sql: string,
  params: unknown[] = [],
  { person = me, aal = "aal2" }: { person?: string; aal?: string } = {},
): Promise<Row[] | string> {
  await c.query("SAVEPOINT op");
  try {
    await c.query(
      "SELECT set_config('app.profile_id', $1, true), set_config('app.aal', $2, true), set_config('role', 'app_operator', true)",
      [person, aal],
    );
    const { rows } = await c.query(sql, params);
    await c.query("SELECT set_config('role', 'none', true)");
    return rows as Row[];
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT op");
    return (e as { code?: string }).code ?? String(e);
  }
}
async function world(run: (c: pg.PoolClient) => Promise<void>) {
  const c = await db.connect();
  await c.query("BEGIN");
  try {
    // The owner may be the operator here, and only here.
    await c.query(
      "GRANT app_operator TO CURRENT_USER WITH INHERIT FALSE, SET TRUE",
    );
    await c.query("INSERT INTO vehicle_makes (id, name) VALUES ($1, $2)", [
      zz,
      MAKE,
    ]);
    await c.query(
      `INSERT INTO vehicle_models (id, make_id, name, unconfirmed)
       VALUES ($1 || '-naja', $1, 'Naja Ñ', true), ($1 || '-taipan', $1, 'Taipán 200', true), ($1 || '-seguro', $1, 'Seguro', false)`,
      [zz],
    );
    await c.query(
      `INSERT INTO vehicle_model_types (model_id, type)
       VALUES ($1 || '-naja', 'motorcycle'), ($1 || '-taipan', 'motorcycle'), ($1 || '-seguro', 'motorcycle'), ($1 || '-seguro', 'moped')`,
      [zz],
    );
    await run(c);
  } finally {
    await rollback(c);
  }
}
async function vehicle(
  c: pg.PoolClient,
  car: {
    type?: string;
    make?: string;
    makeOther?: string;
    model?: string;
    modelOther?: string;
  },
) {
  const { rows } = await c.query(
    `INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ñ decide', $2) RETURNING id`,
    [shop.shopId, mobile()],
  );
  const made = await c.query(
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, make_other, model_id, model_other)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      shop.shopId,
      rows[0].id,
      plateOf("ZZ"),
      car.type ?? "motorcycle",
      car.make ?? null,
      car.makeOther ?? null,
      car.model ?? null,
      car.modelOther ?? null,
    ],
  );
  return made.rows[0].id as string;
}
const entries = async (c: pg.PoolClient, text: string) =>
  (
    (await op(
      c,
      "SELECT * FROM app.catalog_entries() WHERE coalesce(make_other, '') || coalesce(model_other, '') ILIKE '%' || $1 || '%' ORDER BY type, seen DESC",
      [text],
    )) as Row[]
  ).map((r) => r as Row & { entry: string; seq: number | null });
const names = async (c: pg.PoolClient) =>
  (await op(
    c,
    "SELECT * FROM app.catalog_names() WHERE make_id = $1 ORDER BY name",
    [zz],
  )) as Row[];

type Decision = {
  answer: string;
  shown?: number;
  make?: string | null;
  makeName?: string | null;
  model?: string | null;
  modelName?: string | null;
  offer?: boolean;
};
const decide = (
  c: pg.PoolClient,
  entry: string,
  d: Decision,
  who?: { person?: string; aal?: string },
) =>
  op(
    c,
    "SELECT app.catalog_entry_decide($1, $2, $3::catalog_answer, $4, $5, $6, $7, $8)",
    [
      entry,
      d.shown ?? 0,
      d.answer,
      d.make ?? null,
      d.makeName ?? null,
      d.model ?? null,
      d.modelName ?? null,
      d.offer ?? false,
    ],
    who,
  );
const review = (
  c: pg.PoolClient,
  model: string,
  answer: string,
  name: string | null = null,
  shown = 0,
  who?: { person?: string; aal?: string },
) =>
  op(
    c,
    "SELECT app.catalog_name_decide($1, $2, $3::catalog_answer, $4)",
    [`${zz}-${model}`, shown, answer, name],
    who,
  );
const trail = async (c: pg.PoolClient) =>
  (await op(
    c,
    "SELECT answer::text, was, make_name, model_name, actor_id FROM vehicle_catalog_decisions ORDER BY seq",
  )) as Row[];

describe("only the platform's admin decides", () => {
  const CALLS = [
    "SELECT * FROM app.catalog_entries()",
    "SELECT * FROM app.catalog_names()",
    "SELECT * FROM app.catalog_makes()",
    "SELECT * FROM app.catalog_matches('hilux', 'pickup')",
    "SELECT app.catalog_entry_decide(gen_random_uuid(), 0, 'set_aside', NULL, NULL, NULL, NULL, false)",
    "SELECT app.catalog_name_decide('toyota-hilux', 0, 'right', NULL)",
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
      expect(await as(role, { person: me, aal: "aal2" }, sql), sql).toBe(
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
    ])
      expect(
        await as("app_operator", { person: me, aal: "aal2" }, sql),
        sql,
      ).toBe("42501");
  });

  it("a listed admin without the second factor, and a person not listed, see nothing and decide nothing", () =>
    world(async (c) => {
      await vehicle(c, { makeOther: `Zonda ${zz}`, modelOther: "150" });
      const [g] = await entries(c, zz);
      await decide(c, g.entry, { answer: "set_aside" });
      const other = await account(`${randomUUID()}@prueba.cr`, { name: "Ñ" });
      for (const who of [
        { person: me, aal: "aal1" },
        { person: me, aal: "" },
        { person: other, aal: "aal2" },
        { person: shop.ctx.owner.profileId, aal: "aal2" },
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
          await decide(
            c,
            g.entry,
            { answer: "undone", shown: g.seq ?? 0 },
            who,
          ),
        ).toBe("MB003");
        expect(await review(c, "naja", "right", null, 0, who)).toBe("MB003");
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
        "offered",
        "seen",
        "seq",
        "to_make",
        "to_make_id",
        "to_model",
        "to_model_id",
        "type",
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
      await decide(c, mamba.entry, {
        answer: "added",
        make: zz,
        modelName: "Mamba",
      });
      const [now] = await entries(c, `Zonda ${zz}`);
      expect(now).toMatchObject({
        answer: "added",
        to_make: `Zonda ${zz}`,
        to_make_id: null,
        to_model: "Z 150",
        applied: false,
      });
      expect((await entries(c, "Mamba"))[0]).toMatchObject({
        answer: "added",
        to_make: MAKE,
        to_make_id: zz,
      });
      // The page a second tab left open still shows it undecided.
      expect(await decide(c, zonda.entry, { answer: "set_aside" })).toBe(
        "MB052",
      );
      await decide(c, zonda.entry, { answer: "undone", shown: now.seq ?? 0 });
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
          actor_id: me,
        },
        {
          answer: "added",
          was: `${MAKE} Mamba`,
          make_name: MAKE,
          model_name: "Mamba",
          actor_id: me,
        },
        {
          answer: "undone",
          was: `Zonda ${zz} 150`,
          make_name: null,
          model_name: null,
          actor_id: me,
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
          modelName: "Otro",
        }),
      ).toBe("MB054");
      expect(
        await decide(c, g.entry, {
          answer: "added",
          make: zz,
          modelName: "naja n",
        }),
      ).toBe("MB054");
      await decide(c, g.entry, { answer: "matched", model: `${zz}-naja` });
      expect((await entries(c, "najaa"))[0]).toMatchObject({
        answer: "matched",
        to_make: MAKE,
        to_model: "Naja Ñ",
        offered: false,
        applied: false,
      });
    }));

  it("matched to a model its type does not have, it can be offered for it; to one that has it, there is nothing to offer", () =>
    world(async (c) => {
      await vehicle(c, { type: "moped", make: zz, modelOther: "najita" });
      const [g] = await entries(c, "najita");
      await decide(c, g.entry, {
        answer: "matched",
        model: `${zz}-naja`,
        offer: true,
      });
      expect((await entries(c, "najita"))[0]).toMatchObject({
        offered: true,
        applied: false,
      });
      await c.query(
        "INSERT INTO vehicle_model_types (model_id, type) VALUES ($1, 'moped')",
        [`${zz}-naja`],
      );
      const [now] = await entries(c, "najita");
      expect(now.applied).toBe(true);
      // The deploy put it in the catalog: it is undone there no more.
      expect(
        await decide(c, g.entry, { answer: "undone", shown: now.seq ?? 0 }),
      ).toBe("MB052");
      await vehicle(c, { make: zz, modelOther: "najota" });
      const [same] = await entries(c, "najota");
      await decide(c, same.entry, {
        answer: "matched",
        model: `${zz}-naja`,
        offer: true,
      });
      expect((await entries(c, "najota"))[0].offered).toBe(false);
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

  it.each([
    ["no such group", { answer: "set_aside" }, randomUUID(), "MB052"],
    ["no model's name", { answer: "added", make: "toyota" }, null, "MB055"],
    [
      "a name of signs alone",
      { answer: "added", make: "toyota", modelName: "¡!" },
      null,
      "MB055",
    ],
    [
      "a name past 60",
      { answer: "added", make: "toyota", modelName: "a".repeat(61) },
      null,
      "MB055",
    ],
    [
      "a make that is not there",
      { answer: "added", make: "no-existe", modelName: "X1" },
      null,
      "MB055",
    ],
    [
      "both a make and a new one",
      { answer: "added", make: "toyota", makeName: "Otra", modelName: "X1" },
      null,
      "MB055",
    ],
    [
      "a model that is not there",
      { answer: "matched", model: "no-existe" },
      null,
      "MB055",
    ],
    ["an answer of the names'", { answer: "right" }, null, "MB055"],
    ["nothing to undo", { answer: "undone" }, null, "MB055"],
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
          make: zz,
          modelName: "Vieja",
        }),
      ).toBe("MB055");
      expect(await decide(c, g.entry, { answer: "set_aside" })).toHaveLength(1);
    }));

  it("the closest names come first, and say whether the type offers them", () =>
    world(async (c) => {
      const near = (await op(
        c,
        "SELECT * FROM app.catalog_matches($1, 'moped')",
        [`marca ${zz} najaa`],
      )) as Row[];
      expect(near[0]).toEqual({
        make_id: zz,
        make: MAKE,
        model_id: `${zz}-naja`,
        model: "Naja Ñ",
        offered: false,
      });
      const [hilux] = (await op(
        c,
        "SELECT * FROM app.catalog_matches('toyta hilux', 'pickup')",
      )) as Row[];
      expect(hilux).toMatchObject({ model_id: "toyota-hilux", offered: true });
      expect(
        await op(c, "SELECT * FROM app.catalog_matches('¡!', 'pickup')"),
      ).toEqual([]);
    }));
});

describe("the names no second source confirms", () => {
  it("are listed with their make, whether it has a confirmed one, and whether a vehicle uses them", () =>
    world(async (c) => {
      await vehicle(c, { make: zz, model: `${zz}-taipan` });
      expect(await names(c)).toEqual([
        {
          id: `${zz}-naja`,
          make_id: zz,
          make: MAKE,
          name: "Naja Ñ",
          known: true,
          used: false,
          seq: null,
          answer: null,
          new_name: null,
        },
        expect.objectContaining({ name: "Taipán 200", used: true }),
      ]);
    }));

  it("take «Está bien», «Corregir» and «Quitar», each changed or undone until a deploy", () =>
    world(async (c) => {
      const shown = async () =>
        Number((await names(c)).find((n) => n.id === `${zz}-naja`)?.seq ?? 0);
      await review(c, "naja", "right");
      await review(c, "naja", "corrected", " Naga  Ñ ", await shown());
      expect((await names(c))[0]).toMatchObject({
        answer: "corrected",
        name: "Naja Ñ",
        new_name: "Naga Ñ",
      });
      await review(c, "naja", "removed", null, await shown());
      expect((await names(c))[0]).toMatchObject({ answer: "removed" });
      await review(c, "naja", "undone", null, await shown());
      expect((await names(c))[0]).toMatchObject({ answer: null });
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
        [`${zz}-naja`],
      );
      expect(await review(c, "naja", "right")).toBe("MB052");
    }));

  it("one a vehicle uses is not removed, and can be corrected", () =>
    world(async (c) => {
      await vehicle(c, { make: zz, model: `${zz}-taipan` });
      expect(await review(c, "taipan", "removed")).toBe("MB053");
      expect(await review(c, "taipan", "corrected", "Taipán 250")).toHaveLength(
        1,
      );
      expect(await trail(c)).toHaveLength(1);
    }));

  it.each([
    ["no name", "corrected", null, "MB055"],
    ["the very same name", "corrected", "Naja Ñ", "MB055"],
    ["a name past 60", "corrected", "a".repeat(61), "MB055"],
    ["an answer of the typed ones'", "added", null, "MB055"],
    ["nothing to undo", "undone", null, "MB055"],
  ])("%s is refused", (_, answer, name, code) =>
    world(async (c) => {
      expect(await review(c, "naja", answer, name)).toBe(code);
    }),
  );

  it("a page left open while another tab answered is refused", () =>
    world(async (c) => {
      await review(c, "naja", "right");
      expect(await review(c, "naja", "removed")).toBe("MB052");
    }));

  it("the people the trail names are named, and no one else", () =>
    world(async (c) => {
      const other = await account(`${randomUUID()}@prueba.cr`, { name: "Ñ" });
      expect(
        await op(c, "SELECT * FROM app.admin_names($1)", [[me, other]]),
      ).toEqual([]);
      await review(c, "naja", "right");
      expect(
        await op(c, "SELECT * FROM app.admin_names($1)", [[me, other]]),
      ).toEqual([{ id: me, name: "Guillermo Ñ" }]);
    }));
});

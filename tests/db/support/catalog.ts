import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect } from "vitest";
import { applyFiles } from "../../../tools/catalog/decisions.mjs";
import { fold } from "../../../tools/catalog/inputs.mjs";
import { loadCatalog } from "../../../tools/db/catalog-loader.mjs";
import { mobile, plateOf } from "../../support/unique";
import { admin, cleanUp } from "./contexts";
import { rollback } from "./rollback";
import { teamShop } from "./team";

export type Row = Record<string, unknown>;
export type File = Parameters<typeof applyFiles>[1][number];
type Who = { person?: string; aal?: string };
type Dataset = Parameters<typeof applyFiles>[0];
/** One database as its deploys leave it: the dataset without answers, and the files put in so far. */
export type World = { c: pg.PoolClient; base: Dataset; files: File[] };
export type Decision = {
  answer: string;
  shown?: number | null;
  make?: string | null;
  makeName?: string | null;
  model?: string | null;
  modelName?: string | null;
  offer?: boolean;
};

/** Administración's answers over makes of this run's own, with the deploy's own build and load, each test in a transaction it rolls back. */
export function catalogWorld(tag: string) {
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  const zz = `zz-${tag}-${randomUUID().slice(0, 8)}`;
  const key = zz.replaceAll("-", "");
  const MAKE = `Marca ${zz}`;
  const own = (id: unknown) =>
    String(id).includes(zz) || String(id).includes(key);
  const people = {} as {
    me: string;
    shop: Awaited<ReturnType<typeof teamShop>>;
  };
  beforeAll(async () => {
    people.shop = await teamShop("decidir el catálogo");
    people.me = await admin();
  });
  afterAll(async () => {
    await people.shop.cleanUp();
    await db.end();
    await cleanUp();
  });

  /** The operator's context inside the test's own transaction: the rows, or the refusal's code. */
  async function op(
    c: pg.PoolClient,
    sql: string,
    params: unknown[] = [],
    { person = people.me, aal = "aal2" }: Who = {},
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
  const read = async (c: pg.PoolClient, sql: string, params?: unknown[]) => {
    const rows = await op(c, sql, params);
    if (typeof rows === "string") throw new Error(`${rows}: ${sql}`);
    return rows;
  };

  const model = (
    id: string,
    name: string,
    types = ["motorcycle"],
    from = ["f2-b"],
  ) => ({ id: `${zz}-${id}`, make: zz, name, types, from });
  const dataset = (): Dataset => ({
    makes: [{ id: zz, name: MAKE }],
    models: [
      model("naja", "Naja Ñ"),
      model("taipan", "Taipán 200"),
      model("seguro", "Seguro", ["motorcycle", "moped"], ["wikidata"]),
    ],
    merges: { models: {} },
  });

  /** One deploy: the build with these files after the ones it had, its own check of the names, and the load; one refused leaves the database and the files as they were. */
  async function deploy(w: World, ...files: File[]) {
    const put = [...w.files, ...files];
    const { problems, ...built } = applyFiles(w.base, put);
    expect(problems).toEqual([]);
    for (const all of [
      built.makes.map((m) => fold(m.name)),
      built.models.map((m) => `${m.make} ${fold(m.name)}`),
    ])
      expect(all.filter((k, i) => all.indexOf(k) !== i)).toEqual([]);
    await w.c.query("SAVEPOINT deploy");
    try {
      const { rows } = await w.c.query("SELECT id FROM vehicle_makes");
      const loaded = await loadCatalog(
        w.c,
        { version: randomUUID(), ...built },
        {
          scope: [...rows, ...built.makes].map((m) => m.id).filter(own),
        },
      );
      w.files = put;
      return loaded;
    } catch (e) {
      await w.c.query("ROLLBACK TO SAVEPOINT deploy");
      throw e;
    }
  }

  async function world(run: (c: pg.PoolClient, w: World) => Promise<void>) {
    const c = await db.connect();
    await c.query("BEGIN");
    try {
      // The owner may be the operator here, and only here.
      await c.query(
        "GRANT app_operator TO CURRENT_USER WITH INHERIT FALSE, SET TRUE",
      );
      const w = { c, base: dataset(), files: [] };
      await deploy(w);
      await run(c, w);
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
      // Whose; the world's own shop when left out.
      shop?: string;
    },
  ) {
    const shop = car.shop ?? people.shop.shopId;
    const { rows } = await c.query(
      `INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ñ decide', $2) RETURNING id`,
      [shop, mobile()],
    );
    const made = await c.query(
      `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, make_other, model_id, model_other)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [
        shop,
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
    (await read(
      c,
      "SELECT * FROM app.catalog_entries() WHERE coalesce(make_other, '') || coalesce(model_other, '') ILIKE '%' || $1 || '%' ORDER BY type, seen DESC, model_other",
      [text],
    )) as (Row & { entry: string; seq: number })[];
  const names = async (c: pg.PoolClient) =>
    (await read(c, "SELECT * FROM app.catalog_names() ORDER BY name")).filter(
      (n) => own(n.id),
    ) as (Row & { id: string; seq: number })[];
  const nameOf = async (c: pg.PoolClient, id: string) =>
    (await names(c)).find((n) => n.id === id);

  /** One answer over a group, over what its page shows now unless it says otherwise. */
  const decide = async (
    c: pg.PoolClient,
    entry: string,
    d: Decision,
    who?: Who,
  ) =>
    op(
      c,
      "SELECT app.catalog_entry_decide($1, $2, $3::catalog_answer, $4, $5, $6, $7, $8)",
      [
        entry,
        d.shown === undefined
          ? ((
              await read(
                c,
                "SELECT seq FROM app.catalog_entries() WHERE entry = $1",
                [entry],
              )
            )[0]?.seq ?? 0)
          : d.shown,
        d.answer,
        d.make ?? null,
        d.model ?? null,
        d.makeName ?? null,
        d.modelName ?? null,
        d.offer ?? false,
      ],
      who,
    );
  /** The same over a name, by the end of its id. */
  const review = async (
    c: pg.PoolClient,
    id: string,
    answer: string,
    {
      name = null,
      shown,
      ...who
    }: { name?: string | null; shown?: number | null } & Who = {},
  ) => {
    const full = own(id) ? id : `${zz}-${id}`;
    return op(
      c,
      "SELECT app.catalog_name_decide($1, $2, $3::catalog_answer, $4)",
      [
        full,
        shown === undefined ? ((await nameOf(c, full))?.seq ?? 0) : shown,
        answer,
        name,
      ],
      who,
    );
  };

  /** What «Descargar lo decidido» gives, with this run's names alone: the database's others are other tests'. */
  const download = async (c: pg.PoolClient): Promise<File | null> => {
    const [row] = await read(c, "SELECT app.catalog_decided() AS file");
    const f = row.file as File | null;
    if (!f) return null;
    const named = (r: Record<string, string>) =>
      Object.fromEntries(Object.entries(r).filter(([id]) => own(id)));
    return {
      ...f,
      add: f.add.filter((a) => own(a.id)),
      offer: f.offer.filter((o) => own(o.model)),
      rename: named(f.rename),
      remove: f.remove.filter(own),
    };
  };
  /** What changes in it, without what it says of itself. */
  const changes = async (c: pg.PoolClient) => {
    const f = await download(c);
    if (!f) return {};
    return Object.fromEntries(
      Object.entries(f).filter(
        ([k, v]) =>
          k !== "after" && k !== "upto" && v && Object.keys(v).length > 0,
      ),
    );
  };
  /** A vehicle's shop types its model again over the catalog's: the one way back once published. */
  const typeAgain = (c: pg.PoolClient, id: string, modelOther: string) =>
    c.query(
      "UPDATE vehicles SET model_id = NULL, model_other = $2 WHERE id = $1",
      [id, modelOther],
    );
  /** Downloads what waits and deploys it, as Guillermo does. */
  const publish = async (w: World) => {
    const file = await download(w.c);
    expect(file).not.toBeNull();
    const loaded = await deploy(w, file!);
    expect(await changes(w.c)).toEqual({});
    return loaded;
  };
  /** The catalog's row of a name, and the types it is offered for; none for one that is out. */
  const offered = async (c: pg.PoolClient, id: string) => {
    const { rows } = await c.query(
      `SELECT d.name, array_agg(t.type::text ORDER BY t.type::text) AS types FROM vehicle_models d
       JOIN vehicle_model_types t ON t.model_id = d.id WHERE d.id = $1 GROUP BY 1`,
      [id],
    );
    return rows[0] as { name: string; types: string[] } | undefined;
  };
  /** The model a vehicle has now. */
  const modelOf = async (c: pg.PoolClient, car: string) =>
    (await c.query("SELECT model_id FROM vehicles WHERE id = $1", [car]))
      .rows[0].model_id as string | null;
  const trail = (c: pg.PoolClient) =>
    read(
      c,
      "SELECT answer::text, was, make_name, model_name, actor_id FROM vehicle_catalog_decisions ORDER BY seq",
    );

  return {
    zz,
    key,
    MAKE,
    people,
    model,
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
    deploy,
    publish,
    typeAgain,
    offered,
    modelOf,
    trail,
  };
}

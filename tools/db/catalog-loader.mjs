// Loads the catalog's dataset in the caller's transaction (docs/f2.md, "The catalog"); tools/db/catalog.mjs is the deploy's step.

/** @typedef {{ version: string, makes: { id: string, name: string }[], models: { id: string, make: string, name: string, types: string[] }[], merges: { models: Record<string, string> } }} Catalog */

const TWO_WHEELS = new Set(["motorcycle", "moped", "quad"]);
const KIND = {
  automobile: "car",
  suv: "pickup_suv",
  pickup: "pickup_suv",
  special_equipment: "other",
  other: "other",
};

/** Whether the deploy loads its dataset over the database's: only forward, from a checkout that built the loaded one. @param {string} loaded @param {string[]} history prisma/catalog/versions.txt */
export function loadsOver(loaded, history) {
  if (loaded === history.at(-1)) return false;
  if (history.includes(loaded)) return true;
  throw new Error(
    `db:catalog: the database holds the catalog's ${loaded}, which this checkout never built; deploy from a branch that has it (merge main first, docs/deploy.md §5.1).`,
  );
}

/** F2-B's kind, which main's code reads until its contract (docs/deploy.md §5.1). @param {string[]} types */
export function legacyKind(types) {
  const moto = types.filter((t) => TWO_WHEELS.has(t));
  if (moto.length === types.length) return "motorcycle";
  if (moto.length) return "other";
  return KIND[types[0]] ?? "truck";
}

/** @param {import("pg").ClientBase} client inside a transaction, as the tables' owner @param {Catalog} catalog @param {{ scope?: string[] }} [options] the makes it may touch, for tests; all when left out */
export async function loadCatalog(client, catalog, { scope } = {}) {
  const q = (sql, params) => client.query(sql, params);
  const json = (rows) => JSON.stringify(rows);
  const scoped = scope ?? null;
  const outside = catalog.makes.filter((m) => scoped && !scoped.includes(m.id));
  if (outside.length)
    throw new Error(
      `db:catalog: ${outside.map((m) => m.id)} outside the scope.`,
    );
  const makeIds = catalog.makes.map((m) => m.id);
  const modelIds = catalog.models.map((m) => m.id);
  const merges = Object.entries(catalog.merges.models).map(([from, to]) => ({
    from,
    to,
  }));
  const sources = new Set(merges.map((m) => m.from));

  const moved = (
    await q(
      `SELECT d.id, d.make_id FROM public.vehicle_models d
       JOIN jsonb_to_recordset($1::jsonb) AS x(id text, make text) ON x.id = d.id
       WHERE d.make_id <> x.make`,
      [json(catalog.models)],
    )
  ).rows;
  if (moved.length)
    throw new Error(
      `db:catalog: a model keeps its make; ${moved.map((m) => m.id)} would move.`,
    );

  // Gone: in the database, out of the dataset; one a vehicle uses goes only by a merge.
  const gone = (
    await q(
      `SELECT d.id, d.make_id || ' ' || d.name AS name,
              EXISTS (SELECT 1 FROM public.vehicles v WHERE v.model_id = d.id) AS used
       FROM public.vehicle_models d
       WHERE ($1::text[] IS NULL OR d.make_id = ANY ($1)) AND d.id <> ALL ($2)`,
      [scoped, modelIds],
    )
  ).rows;
  const kept = gone.filter((d) => d.used && !sources.has(d.id));
  if (kept.length)
    throw new Error(
      `db:catalog: vehicles use ${kept.map((d) => d.name).join(", ")}; keep each in the dataset or merge it into another.`,
    );
  await q("DELETE FROM public.vehicle_models WHERE id = ANY ($1)", [
    gone.filter((d) => !d.used).map((d) => d.id),
  ]);

  const goneMakes = (
    await q(
      `SELECT m.id, m.name FROM public.vehicle_makes m
       WHERE ($1::text[] IS NULL OR m.id = ANY ($1)) AND m.id <> ALL ($2)`,
      [scoped, makeIds],
    )
  ).rows;
  const usedMakes = (
    await q(
      `SELECT m.name FROM public.vehicle_makes m WHERE m.id = ANY ($1)
       AND (EXISTS (SELECT 1 FROM public.vehicles v WHERE v.make_id = m.id
                    AND (v.model_id IS NULL OR v.model_id <> ALL ($2)))
            OR EXISTS (SELECT 1 FROM public.vehicle_catalog_misses s WHERE s.make_id = m.id))`,
      [goneMakes.map((m) => m.id), [...sources]],
    )
  ).rows;
  if (usedMakes.length)
    throw new Error(
      `db:catalog: vehicles or misses name ${usedMakes.map((m) => m.name).join(", ")}; keep each make in the dataset.`,
    );

  // A row that changes or leaves its name steps aside first, so another may take that name in the same load.
  for (const [table, scopeColumn, rows] of [
    ["vehicle_makes", "id", catalog.makes],
    ["vehicle_models", "make_id", catalog.models],
  ])
    await q(
      `UPDATE public.${table} r SET name = left('~' || r.id, 60)
       FROM public.${table} o
       LEFT JOIN jsonb_to_recordset($2::jsonb) AS x(id text, name text) ON x.id = o.id
       WHERE r.id = o.id AND ($1::text[] IS NULL OR o.${scopeColumn} = ANY ($1))
         AND o.name IS DISTINCT FROM x.name`,
      [scoped, json(rows.map((m) => ({ id: m.id, name: m.name })))],
    );

  const has = new Map();
  for (const m of catalog.models)
    for (const t of m.types)
      has.set(m.make, (has.get(m.make) ?? new Set()).add(t));
  const makes = catalog.makes.map((m) => {
    const types = [...(has.get(m.id) ?? [])];
    return {
      id: m.id,
      name: m.name,
      cars: types.some((t) => !TWO_WHEELS.has(t)),
      motorcycles: types.some((t) => TWO_WHEELS.has(t)),
    };
  });
  await q(
    `INSERT INTO public.vehicle_makes (id, name, cars, motorcycles)
     SELECT id, name, cars, motorcycles
     FROM jsonb_to_recordset($1::jsonb) AS x(id text, name text, cars boolean, motorcycles boolean)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, cars = EXCLUDED.cars, motorcycles = EXCLUDED.motorcycles
     WHERE (vehicle_makes.name, vehicle_makes.cars, vehicle_makes.motorcycles)
           IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.cars, EXCLUDED.motorcycles)`,
    [json(makes)],
  );
  await q(
    `INSERT INTO public.vehicle_models (id, make_id, name, kind)
     SELECT id, make, name, kind::public.vehicle_kind
     FROM jsonb_to_recordset($1::jsonb) AS x(id text, make text, name text, kind text)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind
     WHERE (vehicle_models.name, vehicle_models.kind) IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.kind)`,
    [json(catalog.models.map((m) => ({ ...m, kind: legacyKind(m.types) })))],
  );
  await q(
    `DELETE FROM public.vehicle_model_types t USING public.vehicle_models d
     WHERE d.id = t.model_id AND ($1::text[] IS NULL OR d.make_id = ANY ($1))`,
    [scoped],
  );
  await q(
    `INSERT INTO public.vehicle_model_types (model_id, type)
     SELECT id, type::public.vehicle_type FROM jsonb_to_recordset($1::jsonb) AS x(id text, type text)`,
    [
      json(
        catalog.models.flatMap((m) =>
          m.types.map((type) => ({ id: m.id, type })),
        ),
      ),
    ],
  );

  // A merge moves each vehicle to the merged row with no guard and no trail line, as the workshop wrote nothing.
  let merged = 0;
  const repoint = gone.filter((d) => d.used && sources.has(d.id));
  if (repoint.length) {
    await q(
      "ALTER TABLE public.vehicles DISABLE TRIGGER vehicles_guard, DISABLE TRIGGER vehicles_log",
    );
    merged = (
      await q(
        `UPDATE public.vehicles v SET make_id = d.make_id, model_id = d.id
         FROM jsonb_to_recordset($1::jsonb) AS x("from" text, "to" text)
         JOIN public.vehicle_models d ON d.id = x."to"
         WHERE v.model_id = x."from"`,
        [json(merges)],
      )
    ).rowCount;
    await q(
      "ALTER TABLE public.vehicles ENABLE TRIGGER vehicles_guard, ENABLE TRIGGER vehicles_log",
    );
    await q("DELETE FROM public.vehicle_models WHERE id = ANY ($1)", [
      repoint.map((d) => d.id),
    ]);
  }

  await q("DELETE FROM public.vehicle_makes WHERE id = ANY ($1)", [
    goneMakes.map((m) => m.id),
  ]);
  await q(
    "UPDATE public.vehicle_catalog_state SET version = $1, loaded_at = now()",
    [catalog.version],
  );

  // Kept as they were (docs/forms.md, "Fields that react"): each shows marked until someone fixes it.
  const misfits = (
    await q(
      `SELECT v.type::text, count(*)::int AS n FROM public.vehicles v
       WHERE (v.make_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.vehicle_models d JOIN public.vehicle_model_types t ON t.model_id = d.id
                WHERE d.make_id = v.make_id AND t.type = v.type))
          OR (v.model_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = v.model_id AND t.type = v.type))
       GROUP BY v.type ORDER BY v.type`,
    )
  ).rows;
  return {
    merged,
    removed: { makes: goneMakes.length, models: gone.length },
    misfits: Object.fromEntries(misfits.map((r) => [r.type, r.n])),
  };
}

// Loads the catalog's dataset in the caller's transaction (docs/f2.md, "The catalog"); tools/db/catalog.mjs is the deploy's step.

import { fold, isConfirmed } from "../catalog/inputs.mjs";

/** @typedef {{ version: string, makes: { id: string, name: string }[], models: { id: string, make: string, name: string, types: string[], from: string[] }[], merges: { models: Record<string, string>, byHand: string[] }, removed: { makes: string[], models: string[] }, decided: string[] }} Catalog */

/** Whether the deploy loads its dataset over the database's: only forward, from a checkout that built the loaded one. @param {string} loaded @param {string[]} history prisma/catalog/versions.txt */
export function loadsOver(loaded, history) {
  if (loaded === history.at(-1)) return false;
  if (history.includes(loaded)) return true;
  throw new Error(
    `db:catalog: the database holds the catalog's ${loaded}, which this checkout never built; deploy from a branch that has it (merge main first, docs/deploy.md §5.1).`,
  );
}

/** The names this dataset's files take out, which Administración answered again after the last of them: their vehicles would move, or lose the name, for good. A name's own answer counts, and a group's choice after its removal. @param {import("pg").ClientBase} client @param {Catalog} catalog @param {string[]} ids */
async function answeredAgain(client, catalog, ids) {
  const { rows } = await client.query(
    `WITH said AS (
       SELECT DISTINCT ON (x.entry, CASE WHEN x.entry IS NULL THEN x.model_id END) x.*
       FROM public.vehicle_catalog_decisions x
       ORDER BY x.entry, CASE WHEN x.entry IS NULL THEN x.model_id END, x.seq DESC
     )
     SELECT d.id, d.name, n.answer::text, n.was, n.model_name AS corrected,
            n.seq > u.seq AS again, coalesce(c.seq > n.seq, false) AS chosen, coalesce(c.seq > u.seq, false) AS "chosenAgain"
     FROM public.vehicle_models d
     JOIN said n ON n.entry IS NULL AND n.model_id = d.id
     JOIN public.vehicle_catalog_decisions u ON u.id = $2
     LEFT JOIN (SELECT s.model_id, max(s.seq) AS seq FROM said s WHERE s.entry IS NOT NULL GROUP BY 1) c ON c.model_id = d.id
     WHERE d.id = ANY ($1) AND EXISTS (SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = d.id)`,
    [ids, catalog.decided.at(-1) ?? null],
  );
  const names = new Map(catalog.models.map((m) => [m.id, m.name]));
  return rows.filter((r) => {
    const out = r.answer === "removed" && !r.chosen;
    if (!r.again && !(r.answer === "removed" && r.chosenAgain)) return false;
    const wanted = out ? null : (r.corrected ?? r.was);
    const into = names.get(catalog.merges.models[r.id]);
    if (into === undefined || wanted === null)
      return (into === undefined) !== (wanted === null);
    return fold(into) !== fold(wanted);
  });
}

/** Over a name this dataset's files leave otherwise than Administración said since. @param {string[]} names */
const answeredOver = (names) =>
  new Error(
    `db:catalog: Administración answered again over ${names.map((n) => `«${n}»`).join(", ")} after the last file of this dataset; download it again and build with it beside the files already deployed, in the place of one that was not; when nothing waits, with the deployed ones alone (docs/f2.md, "The catalog's decisions").`,
  );

/** Moves the vehicles saved with a text whose answer is published, by this deploy or before, in every shop, each with its history's line: once for each answer, so one its shop typed back stays (docs/f2.md, "Vehicles saved with «Otra» or «Otro»"). @param {import("pg").ClientBase} client @param {Catalog} catalog */
async function moveTyped(client, catalog) {
  const upto = catalog.decided.at(-1) ?? null;
  const answered = await client.query(
    "SELECT 1 FROM public.vehicle_catalog_decisions d WHERE d.id = $1",
    [upto],
  );
  if (!answered.rowCount) return 0;
  // Never «cambió la marca», a person's line; the guard stays, for the revision an open form is held to.
  await client.query(
    "ALTER TABLE public.vehicles DISABLE TRIGGER vehicles_log",
  );
  const { rows } = await client.query(
    `WITH said AS (
       -- A group's last answer, and a name's: one undone or changed after the file moves nothing.
       SELECT DISTINCT ON (d.entry, CASE WHEN d.entry IS NULL THEN d.model_id END) d.* FROM public.vehicle_catalog_decisions d
       ORDER BY d.entry, CASE WHEN d.entry IS NULL THEN d.model_id END, d.seq DESC
     ), upto AS (
       SELECT u.seq FROM public.vehicle_catalog_decisions u WHERE u.id = $1
     ), leaves AS (
       -- A name removed after the file, that no group chose since (app.catalog_named).
       SELECT r.model_id FROM said r
       WHERE r.entry IS NULL AND r.answer = 'removed' AND r.seq > (SELECT u.seq FROM upto u)
         AND r.seq > coalesce((SELECT max(c.seq) FROM said c WHERE c.entry IS NOT NULL AND c.model_id = r.model_id), 0)
     ), name AS (
       SELECT s.id AS decision, s.entry, s.answer, k.id AS make_id, k.name AS make, m.id AS model_id, m.name AS model,
              EXISTS (SELECT 1 FROM leaves l WHERE l.model_id = m.id) AS leaves
       FROM said s
       LEFT JOIN public.vehicle_models m ON m.id = coalesce($2::jsonb ->> s.model_id, s.model_id)
       JOIN public.vehicle_makes k ON k.id = coalesce(m.make_id, s.make_id)
       WHERE s.entry IS NOT NULL AND s.answer IN ('added', 'matched') AND (s.model_id IS NULL OR m.id IS NOT NULL)
         AND s.seq <= (SELECT u.seq FROM upto u)
     ), kept AS (
       SELECT DISTINCT md5(concat_ws('|', m.type::text, coalesce(m.make_id, ''), app.catalog_key(m.make_other), app.catalog_key(m.model_other)))::uuid AS entry
       FROM public.vehicle_catalog_misses m WHERE m.type IS NOT NULL
     ), typed AS MATERIALIZED (
       -- Each vehicle's group as app.catalog_entries has it, or the one from before the types where its type has none.
       SELECT v.id, v.shop_id, v.type, v.make_other, v.model_other, concat_ws(' ', coalesce(k.name, v.make_other), v.model_other) AS was,
              coalesce(x.entry, md5(concat_ws('|', '', g.key))::uuid) AS entry
       FROM public.vehicles v
       LEFT JOIN public.vehicle_makes k ON k.id = v.make_id
       CROSS JOIN LATERAL (SELECT concat_ws('|', coalesce(v.make_id, ''), app.catalog_key(v.make_other), app.catalog_key(v.model_other)) AS key) g
       LEFT JOIN kept x ON x.entry = md5(concat_ws('|', v.type::text, g.key))::uuid
       WHERE v.make_other IS NOT NULL OR v.model_other IS NOT NULL
     ), goes AS (
       -- A make typed alone, added with the model a make needs: that model only when the text says it, besides the make.
       SELECT t.id, t.type, t.was, n.decision, CASE WHEN n.leaves THEN concat(n.make, ' ', n.model) END AS leaving, n.make_id, n.make,
              CASE WHEN w.model THEN n.model_id END AS model_id, CASE WHEN w.model THEN n.model END AS model
       FROM typed t
       JOIN name n ON n.entry = t.entry
       CROSS JOIN LATERAL (
         SELECT t.model_other IS NOT NULL OR n.answer = 'matched'
             OR app.catalog_key(t.make_other) = app.catalog_key(concat(n.make, ' ', n.model))
             OR (app.catalog_key(t.make_other) = app.catalog_key(n.model) AND app.catalog_key(n.model) <> app.catalog_key(n.make))
             OR NOT EXISTS (
               SELECT unnest(string_to_array(app.search_key(n.model), ' '))
               EXCEPT ALL (SELECT unnest(string_to_array(app.search_key(t.make_other), ' '))
                           EXCEPT ALL SELECT unnest(string_to_array(app.search_key(n.make), ' ')))) AS model
       ) w
       WHERE NOT EXISTS (SELECT 1 FROM public.customer_events e
                         WHERE e.shop_id = t.shop_id AND e.vehicle_id = t.id AND e.decision_id = n.decision)
     ), moved AS (
       UPDATE public.vehicles v
       SET make_id = g.make_id, make_other = NULL, model_id = g.model_id, model_other = NULL
       FROM goes g
       -- Its type has to offer the name (MB032).
       WHERE v.id = g.id AND EXISTS (
         SELECT 1 FROM public.vehicle_models o JOIN public.vehicle_model_types o_type ON o_type.model_id = o.id
         WHERE o.make_id = g.make_id AND o.id = coalesce(g.model_id, o.id) AND o_type.type = g.type)
       RETURNING v.id, v.shop_id, v.customer_id, g.was, concat_ws(' ', g.make, g.model) AS becomes, g.decision, g.leaving
     ), lines AS (
       INSERT INTO public.customer_events (shop_id, action, customer_id, vehicle_id, was, becomes, decision_id)
       SELECT shop_id, 'vehicle.catalogued', customer_id, id, was, becomes, decision FROM moved
     )
     SELECT count(*)::int AS n, coalesce(array_agg(DISTINCT m.leaving) FILTER (WHERE m.leaving IS NOT NULL), '{}') AS leaving FROM moved m`,
    [upto, JSON.stringify(catalog.merges.models)],
  );
  const [{ n, leaving }] = rows;
  if (leaving.length) throw answeredOver(leaving);
  await client.query("ALTER TABLE public.vehicles ENABLE TRIGGER vehicles_log");
  return n;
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
  // An answer given meanwhile waits, and is then over what this leaves (app.catalog_entry_decide, app.catalog_name_decide).
  await q("SELECT pg_advisory_xact_lock(hashtext('catalog'))");
  const [over] = (
    await q(
      `SELECT s.decided FROM public.vehicle_catalog_state s
       JOIN public.vehicle_catalog_decisions d ON d.id = s.decided`,
    )
  ).rows;
  if (over && !catalog.decided.includes(over.decided))
    throw new Error(
      "db:catalog: the database holds answers of Administración's this dataset does not; keep every file deployed, download it again and build with both (docs/f2.md, \"The catalog's decisions\").",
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

  // Gone: in the database, out of the dataset; one a vehicle uses goes only by a merge, or stays if Administración removed it (stays).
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
  const unexplained = kept.filter(
    (d) => !catalog.removed.models.includes(d.id),
  );
  if (unexplained.length)
    throw new Error(
      `db:catalog: vehicles use ${unexplained.map((d) => d.name).join(", ")}; keep each in the dataset or merge it into another.`,
    );
  const again = await answeredAgain(
    client,
    catalog,
    gone
      .map((d) => d.id)
      .filter(
        (id) =>
          catalog.removed.models.includes(id) ||
          (sources.has(id) && !catalog.merges.byHand.includes(id)),
      ),
  );
  if (again.length) throw answeredOver(again.map((r) => r.name));
  // It keeps its name for the vehicle that has it, and no type, so no form offers it.
  const stays = kept.map((d) => d.id);
  await q("DELETE FROM public.vehicle_models WHERE id = ANY ($1)", [
    gone.filter((d) => !d.used).map((d) => d.id),
  ]);

  const goneMakes = (
    await q(
      `SELECT m.id, m.name FROM public.vehicle_makes m
       WHERE ($1::text[] IS NULL OR m.id = ANY ($1)) AND m.id <> ALL ($2)
         AND NOT EXISTS (SELECT 1 FROM public.vehicle_models d WHERE d.make_id = m.id AND d.id = ANY ($3))`,
      [scoped, makeIds, stays],
    )
  ).rows;
  const usedMakes = (
    await q(
      `SELECT m.id, m.name FROM public.vehicle_makes m WHERE m.id = ANY ($1)
       AND (EXISTS (SELECT 1 FROM public.vehicles v WHERE v.make_id = m.id
                    AND (v.model_id IS NULL OR v.model_id <> ALL ($2)))
            OR EXISTS (SELECT 1 FROM public.vehicle_catalog_misses s WHERE s.make_id = m.id))`,
      [goneMakes.map((m) => m.id), [...sources]],
    )
  ).rows;
  const refused = usedMakes.filter(
    (m) => !catalog.removed.makes.includes(m.id),
  );
  if (refused.length)
    throw new Error(
      `db:catalog: vehicles or misses name ${refused.map((m) => m.name).join(", ")}; keep each make in the dataset.`,
    );
  const staysMakes = usedMakes.map((m) => m.id);
  const leaves = goneMakes.filter((m) => !staysMakes.includes(m.id));

  // A row that changes or leaves its name steps aside first, so another may take that name in the same load.
  for (const [table, scopeColumn, rows, leaving] of [
    ["vehicle_makes", "id", catalog.makes, leaves.map((m) => m.id)],
    [
      "vehicle_models",
      "make_id",
      catalog.models,
      gone.map((d) => d.id).filter((id) => !stays.includes(id)),
    ],
  ])
    await q(
      `UPDATE public.${table} r SET name = left('~' || r.id, 60)
       FROM public.${table} o
       LEFT JOIN jsonb_to_recordset($2::jsonb) AS x(id text, name text) ON x.id = o.id
       WHERE r.id = o.id AND ($1::text[] IS NULL OR o.${scopeColumn} = ANY ($1))
         AND o.name IS DISTINCT FROM x.name AND (x.id IS NOT NULL OR o.id = ANY ($3))`,
      [scoped, json(rows.map((m) => ({ id: m.id, name: m.name }))), leaving],
    );

  await q(
    `INSERT INTO public.vehicle_makes (id, name)
     SELECT id, name FROM jsonb_to_recordset($1::jsonb) AS x(id text, name text)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
     WHERE vehicle_makes.name IS DISTINCT FROM EXCLUDED.name`,
    [json(catalog.makes)],
  );
  await q(
    `INSERT INTO public.vehicle_models (id, make_id, name, unconfirmed)
     SELECT id, make, name, unconfirmed
     FROM jsonb_to_recordset($1::jsonb) AS x(id text, make text, name text, unconfirmed boolean)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, unconfirmed = EXCLUDED.unconfirmed
     WHERE (vehicle_models.name, vehicle_models.unconfirmed) IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.unconfirmed)`,
    [
      json(
        catalog.models.map(({ id, make, name, from }) => ({
          id,
          make,
          name,
          unconfirmed: !isConfirmed({ from }),
        })),
      ),
    ],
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
    leaves.map((m) => m.id),
  ]);
  await q(
    `UPDATE public.vehicle_catalog_state
     SET version = $1, loaded_at = now(), decided = $2, merges = $3::jsonb`,
    [
      catalog.version,
      catalog.decided.at(-1) ?? null,
      json(catalog.merges.models),
    ],
  );

  const catalogued = await moveTyped(client, catalog);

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
    catalogued,
    removed: { makes: leaves.length, models: gone.length - stays.length },
    kept: stays.length,
    misfits: Object.fromEntries(misfits.map((r) => [r.type, r.n])),
  };
}

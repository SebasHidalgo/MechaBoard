import "server-only";
import { z } from "zod";
import type { VehicleType } from "@/lib/customers";
import { fold } from "@/lib/vehicle-form";
import {
  CatalogDecisionError,
  type OperatorContext,
  withOperator,
} from "@/server/db";
import { describeError } from "@/server/modules/shops/messages";
import type { NameUnderReview } from "@/shared/catalog";
import { HISTORY_SIZES, historyWindow, shownRange } from "@/shared/history";

// Administración's catalog (docs/f2.md, "The catalog"): what the shops typed and the names no second source confirms, decided through app.catalog_entry_decide and app.catalog_name_decide alone.

export type CatalogAnswer =
  "added" | "matched" | "set_aside" | "right" | "corrected" | "removed";

/** What the shops typed for one type, whatever its case or accents, and what was decided of it; never by whom, where or when. */
export type TypedEntry = {
  entry: string;
  type: VehicleType | null;
  makeId: string | null;
  make: string | null;
  makeOther: string | null;
  modelOther: string | null;
  seen: number;
  seq: number;
  answer: "added" | "matched" | "set_aside" | null;
  toMakeId: string | null;
  toMake: string | null;
  toModel: string | null;
  offered: boolean;
  applied: boolean;
};

/** The most typed first, and no more than this. */
export const TYPED_MOST = 300;

const typed = (ctx: OperatorContext, entry: string | null) =>
  withOperator(
    ctx,
    (tx) => tx.$queryRaw<TypedEntry[]>`
      SELECT entry, type::text AS type, make_id AS "makeId", make, make_other AS "makeOther",
             model_other AS "modelOther", seen, coalesce(seq, 0) AS seq, answer::text AS answer,
             to_make_id AS "toMakeId", to_make AS "toMake", to_model AS "toModel", offered, applied
      FROM app.catalog_entries()
      WHERE ${entry}::uuid IS NULL OR entry = ${entry}::uuid
      ORDER BY seen DESC, coalesce(make, make_other), model_other`,
  );

/** Whether an answer waits for the next deploy: it changes the catalog, and is not in it yet. */
export const waits = (e: TypedEntry) =>
  (e.answer === "added" || e.offered) && !e.applied;

// Few enough that adding it stays near; a search finds the rest.
const CLOSEST = 5;

export type CatalogMatch = {
  makeId: string;
  make: string;
  modelId: string | null;
  model: string | null;
  // Whether the entry's type offers it already.
  offered: boolean;
};

/** One group, with the catalog's closest names to `query` or to what was typed; a make alone only for a make typed alone. */
export async function typedEntry(
  ctx: OperatorContext,
  entry: string,
  query?: string,
) {
  // Made of the text typed (md5): no version in it, so a guid and no uuid.
  if (!z.guid().safeParse(entry).success) return null;
  const [found] = await typed(ctx, entry);
  if (!found) return null;
  const text = query?.trim() || typedText(found);
  const near = await withOperator(
    ctx,
    (tx) => tx.$queryRaw<CatalogMatch[]>`
      SELECT make_id AS "makeId", make, model_id AS "modelId", model, offered
      FROM app.catalog_matches(${text}, ${found.type}::vehicle_type)`,
  );
  return {
    entry: found,
    matches: near
      .filter((m) => m.modelId || !found.modelOther)
      .slice(0, CLOSEST),
  };
}

/** A group's text as the shops wrote it, its make the catalog's when they chose it. */
export const typedText = (
  e: Pick<TypedEntry, "make" | "makeOther" | "modelOther">,
) => [e.make ?? e.makeOther, e.modelOther].filter(Boolean).join(" ");

/** The catalog's makes, for a new model's. */
export const catalogMakes = (ctx: OperatorContext) =>
  withOperator(
    ctx,
    (tx) => tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT id, name FROM app.catalog_makes() ORDER BY lower(name)`,
  );

export type EntryDecision =
  | { answer: "added"; make: string; model: string }
  | {
      answer: "matched";
      makeId?: string;
      modelId?: string;
      offer: boolean;
    }
  | { answer: "set_aside" | "undone" };

/** Why the catalog does not take a name, for its field; none for any other refusal. */
export const nameProblem = (e: unknown) =>
  e instanceof CatalogDecisionError &&
  (e.reason === "exists" || e.reason === "invalid")
    ? describeError(e)
    : undefined;

/** Whether an answer was over one that is no longer the last. */
export const answeredSince = (e: unknown) =>
  e instanceof CatalogDecisionError && e.reason === "changed";

/** One answer over a group; the database holds who may, what the page showed, and what the catalog has. */
export async function decideEntry(
  ctx: OperatorContext,
  entry: string,
  shown: number,
  d: EntryDecision,
) {
  let makeId: string | null = null;
  let newMake: string | null = null;
  if (d.answer === "added") {
    // As the vehicle form does: a make the catalog has, whatever its spelling, is that one.
    const known = (await catalogMakes(ctx)).find(
      (m) => fold(m.name) === fold(d.make),
    );
    makeId = known?.id ?? null;
    newMake = known ? null : d.make;
  } else if (d.answer === "matched" && !d.modelId) makeId = d.makeId ?? null;
  await withOperator(
    ctx,
    (tx) => tx.$queryRaw`
      SELECT app.catalog_entry_decide(${entry}::uuid, ${shown}::int, ${d.answer}::catalog_answer, ${makeId},
        ${newMake}, ${d.answer === "matched" ? (d.modelId ?? null) : null},
        ${d.answer === "added" ? d.model : null}, ${d.answer === "matched" && d.offer})::text`,
  );
}

/** The names no second source confirms, by make: the makes with none confirmed first, then the ones with more names, an order no answer changes. */
async function namesUnderReview(ctx: OperatorContext) {
  const rows = await withOperator(
    ctx,
    (tx) => tx.$queryRaw<NameUnderReview[]>`
      SELECT id, make_id AS "makeId", make, name, known, used, coalesce(seq, 0) AS seq, answer::text AS answer,
             new_name AS "newName"
      FROM app.catalog_names() ORDER BY name`,
  );
  const makes = [...Map.groupBy(rows, (r) => r.makeId).values()].map(
    (names) => ({
      id: names[0].makeId,
      name: names[0].make,
      known: names[0].known,
      left: names.filter((n) => !n.answer).length,
      names,
    }),
  );
  makes.sort(
    (a, b) =>
      Number(a.known) - Number(b.known) ||
      b.names.length - a.names.length ||
      a.name.localeCompare(b.name, "es"),
  );
  return {
    makes,
    // Where the review goes on; with every name answered, the list from its start.
    first: (makes.find((m) => m.left) ?? makes.at(0))?.id,
    total: rows.length,
    left: rows.filter((r) => !r.answer).length,
  };
}

/** One answer over a name, or the same «Está bien» over several, all or none. */
export const decideNames = (
  ctx: OperatorContext,
  names: { id: string; shown: number }[],
  answer: "right" | "corrected" | "removed" | "undone",
  newName: string | null = null,
) =>
  withOperator(
    ctx,
    (tx) => tx.$queryRaw`
      SELECT app.catalog_name_decide(n.id, n.shown, ${answer}::catalog_answer, ${newName})::text
      FROM jsonb_to_recordset(${JSON.stringify(names)}::jsonb) AS n(id text, shown int)`,
  );

/** The catalog's three parts: what is typed and undecided, the names, and what is decided; `waiting`, the answers no deploy has put in the catalog yet. */
export async function catalogCounts(ctx: OperatorContext) {
  const [entries, names] = await Promise.all([
    typed(ctx, null),
    namesUnderReview(ctx),
  ]);
  return {
    undecided: entries.filter((e) => !e.answer),
    decided: entries.filter((e) => e.answer),
    names,
    waiting: entries.filter(waits).length + names.total - names.left,
  };
}
export type CatalogCounts = Awaited<ReturnType<typeof catalogCounts>>;

/** What the build puts into the dataset (tools/catalog/decisions.mjs), whole each time: names of vehicles alone, never what was typed, by whom or when. */
export async function decisionsFile(ctx: OperatorContext) {
  const rows = await withOperator(
    ctx,
    (tx) => tx.$queryRaw<
      {
        answer: CatalogAnswer | "undone";
        type: string | null;
        makeId: string | null;
        make: string | null;
        modelId: string | null;
        model: string | null;
        offered: boolean;
      }[]
    >`SELECT answer::text AS answer, type::text AS type, make_id AS "makeId", make_name AS make,
             model_id AS "modelId", model_name AS model, offered
      FROM (SELECT DISTINCT ON (coalesce(entry::text, model_id)) *
            FROM vehicle_catalog_decisions ORDER BY coalesce(entry::text, model_id), seq DESC) d
      ORDER BY make_name, model_name, model_id, type`,
  );
  const of = (answer: CatalogAnswer) => rows.filter((r) => r.answer === answer);
  return {
    add: of("added").map((r) => ({
      type: r.type!,
      ...(r.makeId && { makeId: r.makeId }),
      make: r.make!,
      model: r.model!,
    })),
    offer: of("matched")
      .filter((r) => r.offered)
      .map((r) => ({ model: r.modelId!, type: r.type! })),
    right: of("right").map((r) => r.modelId!),
    rename: Object.fromEntries(
      of("corrected").map((r) => [r.modelId!, r.model!]),
    ),
    remove: of("removed").map((r) => r.modelId!),
  };
}

export type CatalogLogEntry = {
  seq: number;
  createdAt: Date;
  answer: CatalogAnswer | "undone";
  // A group typed, still there to open; null for a name's.
  entry: string | null;
  type: VehicleType | null;
  was: string;
  makeName: string | null;
  modelName: string | null;
  offered: boolean;
  actorName: string | null;
};

/** How many lines each of Registro's trails holds. */
export const logTotals = (ctx: OperatorContext) =>
  withOperator(ctx, async (tx) => {
    const [totals] = await tx.$queryRaw<
      { invitations: number; catalog: number }[]
    >`SELECT (SELECT count(*)::int FROM admin_events) AS invitations,
             (SELECT count(*)::int FROM vehicle_catalog_decisions) AS catalog`;
    return totals;
  });

/** The catalog's trail, a page at a time as Registro's other one. */
export const catalogLog = (
  ctx: OperatorContext,
  {
    page = 1,
    size = HISTORY_SIZES[0],
  }: { page?: number; size?: number | "todos" } = {},
) =>
  withOperator(
    ctx,
    async (tx) => {
      const [{ total }] = await tx.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total FROM vehicle_catalog_decisions`;
      const w = historyWindow(total, page, size);
      const rows = await tx.$queryRaw<
        (Omit<CatalogLogEntry, "actorName"> & { actorId: string | null })[]
      >`SELECT seq, created_at AS "createdAt", answer::text AS answer, entry, type::text AS type, was,
               make_name AS "makeName", model_name AS "modelName", offered, actor_id AS "actorId"
        FROM vehicle_catalog_decisions ORDER BY seq DESC LIMIT ${w.take} OFFSET ${w.skip}`;
      const ids = [...new Set(rows.flatMap((r) => r.actorId ?? []))];
      const names = new Map(
        (
          await tx.$queryRaw<{ id: string; name: string }[]>`
            SELECT id, name FROM app.admin_names(${ids}::uuid[])`
        ).map((n) => [n.id, n.name]),
      );
      return {
        entries: rows.map(({ actorId, ...r }) => ({
          ...r,
          actorName: actorId ? (names.get(actorId) ?? null) : null,
        })),
        page: w.page,
        size: w.take,
        total,
        pages: w.pages,
        ...shownRange(w.skip, rows.length),
        capped: w.capped,
      };
    },
    { snapshot: true },
  );

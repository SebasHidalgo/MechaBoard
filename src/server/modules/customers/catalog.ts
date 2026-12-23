import "server-only";
import { cacheLife } from "next/cache";
import { z } from "zod";
import { VEHICLE_TYPE_LABEL } from "@/lib/customer-display";
import { isVehicleType, type VehicleType } from "@/lib/customers";
import {
  chosenText,
  fold,
  makeDropped,
  modelDropped,
  LISTED_MAKE,
  LISTED_TYPE,
  OTHER_CHOICE,
  otherField,
  type CatalogEntry,
  type FormCatalog,
  type TypeMakes,
} from "@/lib/vehicle-form";
import { BASE } from "@/lib/form-changes";
import { withCatalog, withShop, type ShopContext } from "@/server/db";
import type { ActionResult } from "@/shared/result";

// The global catalog (R6, F2-G3): a type's makes, a make's models of a type; each answer small, from the server's cache.

// The makes this shop uses most for a type, offered first.
const LEAD = 5;

const byName = (a: CatalogEntry, b: CatalogEntry) =>
  a.name.localeCompare(b.name, "es");

/** The dataset loaded last (tools/db/catalog.mjs), read again once a minute: a load comes only with a deploy, whose new servers start without a cache. */
async function catalogVersion(): Promise<string> {
  "use cache";
  cacheLife("minutes");
  const row = await withCatalog((db) =>
    db.vehicleCatalogState.findUnique({
      where: { id: true },
      select: { version: true },
    }),
  );
  return row?.version ?? "";
}

/** A type's makes by name. */
async function typeMakes(
  version: string,
  type: VehicleType,
): Promise<CatalogEntry[]> {
  "use cache";
  cacheLife("max");
  const makes = await withCatalog((db) =>
    db.vehicleMake.findMany({
      where: { models: { some: { types: { some: { type } } } } },
      select: { id: true, name: true },
    }),
  );
  return makes.sort(byName);
}

async function typeModels(
  version: string,
  makeId: string,
  type: VehicleType,
): Promise<CatalogEntry[]> {
  "use cache";
  cacheLife("max");
  const models = await withCatalog((db) =>
    db.vehicleModel.findMany({
      where: { makeId, types: { some: { type } } },
      select: { id: true, name: true },
    }),
  );
  return models.sort(byName);
}

/** A type's makes: the ones this shop has used most for it first (`lead` of them), then the rest by name. */
export async function makesFor(
  ctx: ShopContext,
  type: VehicleType,
): Promise<TypeMakes> {
  const [makes, used] = await Promise.all([
    typeMakes(await catalogVersion(), type),
    withShop(ctx, (db) =>
      db.vehicle.groupBy({
        by: ["makeId"],
        where: { type, makeId: { not: null } },
        _count: { makeId: true },
        orderBy: [{ _count: { makeId: "desc" } }, { makeId: "asc" }],
        take: LEAD,
      }),
    ),
  ]);
  const first = used.flatMap((u) => makes.filter((m) => m.id === u.makeId));
  const rest = makes.filter((m) => !first.includes(m));
  return { type, makes: [...first, ...rest], lead: first.length };
}

/** A make's models of a type, by name; none, and nothing cached, for a make the type does not have. */
export async function modelsFor(makeId: string, type: VehicleType) {
  const version = await catalogVersion();
  const makes = await typeMakes(version, type);
  return makes.some((m) => m.id === makeId)
    ? typeModels(version, makeId, type)
    : [];
}

type Saved = FormCatalog["saved"];

/** The lists a vehicle form starts with: the type's makes, and the make's models of it; editing, what was saved; new, none until a type. */
async function formCatalog(
  ctx: ShopContext,
  v?: { type: string; make: CatalogEntry | null; model: CatalogEntry | null },
): Promise<FormCatalog> {
  const type = isVehicleType(v?.type) ? v.type : null;
  if (!v || !type) return { makes: null, models: null, saved: null };
  const [makes, list] = await Promise.all([
    makesFor(ctx, type),
    v.make ? modelsFor(v.make.id, type) : null,
  ]);
  return {
    makes,
    models: v.make && list ? { makeId: v.make.id, type, list } : null,
    saved: { type, make: v.make, model: v.model },
  };
}

const same = (a: string | null, b: CatalogEntry | null | undefined) =>
  !!a && !!b && fold(a) === fold(b.name);

// What was sent, its make and model by name, without what only tells how they were chosen.
function chosenValues(sent: Record<string, string>) {
  const values = { ...sent };
  for (const f of ["make", "model"] as const)
    values[f] = chosenText(sent, f)?.trim() ?? "";
  for (const k of [
    otherField("make"),
    otherField("model"),
    LISTED_TYPE,
    LISTED_MAKE,
  ])
    delete values[k];
  return values;
}

/** A form «Ver marcas» or «Ver modelos» sent back before the scripts (F2-H): the lists of its type and make, and a make or model of another list cleared, said as a type change says it. */
async function reloadedForm(
  ctx: ShopContext,
  sent: Record<string, string>,
  saved: Saved,
) {
  const type = isVehicleType(sent.type) ? sent.type : null;
  const values = chosenValues(sent);
  const { make, model } = values;
  // Chosen from the page's list, not written beside «Otra» or «Otro».
  const listed = (f: keyof typeof OTHER_CHOICE) =>
    !!sent[f] && sent[f] !== OTHER_CHOICE[f];
  const kept = saved && saved.type === type ? saved : null;
  const makes = type ? await makesFor(ctx, type) : null;
  const known =
    makes?.makes.find((m) => same(make, m)) ??
    (same(make, kept?.make) ? kept!.make : null);
  const list = known && type ? await modelsFor(known.id, type) : null;
  const label = type ? VEHICLE_TYPE_LABEL[type] : "";
  let notice: string | null = null;
  if (type && make && listed("make") && !known) {
    notice = makeDropped(make, model, label);
    values.make = "";
    values.model = "";
  } else if (
    list &&
    model &&
    listed("model") &&
    !list.some((m) => same(model, m)) &&
    !(kept?.make?.id === known?.id && same(model, kept?.model))
  ) {
    // The same make under another type is said; another make's models are simply others.
    if (
      sent[LISTED_TYPE] !== type &&
      fold(sent[LISTED_MAKE] ?? "") === fold(make)
    )
      notice = modelDropped(model, label);
    values.model = "";
  }
  const catalog: FormCatalog = {
    makes,
    models: known && list && type ? { makeId: known.id, type, list } : null,
    saved,
  };
  return { catalog, values, notice };
}

/** A make and a model as typed, found among the type's (folded), else «Otra»/«Otro»; an edit keeps a saved one the type no longer has while neither it nor the type changes. */
export async function resolveCatalog(
  ctx: ShopContext,
  typed: {
    type: VehicleType | null;
    make: string | null;
    model: string | null;
  },
  vehicleId?: string,
) {
  const { type } = typed;
  const make = typed.make?.trim() || null;
  const model = typed.model?.trim() || null;
  const saved: Saved =
    vehicleId && z.uuid().safeParse(vehicleId).success
      ? await withShop(ctx, (db) =>
          db.vehicle.findFirst({
            where: { id: vehicleId },
            select: {
              type: true,
              make: { select: { id: true, name: true } },
              model: { select: { id: true, name: true } },
            },
          }),
        )
      : null;
  const kept = saved && saved.type === type ? saved : null;
  const makes =
    make && type ? await typeMakes(await catalogVersion(), type) : [];
  const known =
    makes.find((m) => same(make, m)) ??
    (same(make, kept?.make) ? kept!.make : null);
  const models = known && model && type ? await modelsFor(known.id, type) : [];
  const listed =
    models.find((m) => same(model, m)) ??
    (known && kept?.make?.id === known.id && same(model, kept.model)
      ? kept.model
      : null);
  return {
    makeId: known?.id ?? null,
    makeOther: known ? null : make,
    modelId: listed?.id ?? null,
    modelOther: listed ? null : model,
  };
}

type Shown = {
  type: string;
  make: CatalogEntry | null;
  model: CatalogEntry | null;
};

/** A vehicle form's lists and first state: after «Ver marcas» or «Ver modelos», the values sent and what they no longer fit, said (F2-H); else the saved vehicle's. */
export async function vehicleFormStart(
  ctx: ShopContext,
  answer: ActionResult<never> | null,
  v?: Shown,
) {
  if (answer && !answer.ok && answer.reloaded && answer.values) {
    const saved =
      v && isVehicleType(v.type)
        ? { type: v.type, make: v.make, model: v.model }
        : null;
    const values = chosenValues(answer.values);
    // Left as the page showed them: someone else's since are the form's (docs/forms.md, "Someone else's save"), so the lists are the saved vehicle's.
    const untouched =
      !!saved &&
      (["type", "make", "model"] as const).every(
        (k) => values[k] === values[`${BASE}${k}`],
      );
    const r = untouched
      ? { catalog: await formCatalog(ctx, v), values, notice: null }
      : await reloadedForm(ctx, answer.values, saved);
    return {
      catalog: r.catalog,
      answer: {
        ...answer,
        values: r.values,
        error: r.notice ?? "",
        ...(r.notice && { tone: "info" as const }),
      },
    };
  }
  return { catalog: await formCatalog(ctx, v), answer };
}

import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";
import { isVehicleType, type VehicleType } from "@/lib/customers";
import {
  fold,
  type CatalogEntry,
  type FormCatalog,
  type TypeMakes,
} from "@/lib/vehicle-form";
import { withCatalog, withShop, type ShopContext } from "@/server/db";

// The global catalog (R6, F2-G3): a type's makes, a make's models of a type; each answer small, from the server's cache.

const TAG = "catalog";
// The makes this shop uses most for a type, offered first.
const LEAD = 5;

const byName = (a: CatalogEntry, b: CatalogEntry) =>
  a.name.localeCompare(b.name, "es");

/** The dataset loaded last (tools/db/catalog.mjs): the lists below are cached under it, so a new load is read within a second or two. */
async function catalogVersion(): Promise<string> {
  "use cache";
  cacheTag(TAG);
  cacheLife("seconds");
  const row = await withCatalog((db) =>
    db.vehicleCatalogState.findUnique({
      where: { id: true },
      select: { version: true },
    }),
  );
  return row?.version ?? "";
}

async function typeMakes(
  version: string,
  type: VehicleType,
): Promise<CatalogEntry[]> {
  "use cache";
  cacheTag(TAG, `${TAG}:${version}`);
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
  cacheTag(TAG, `${TAG}:${version}`);
  cacheLife("max");
  const models = await withCatalog((db) =>
    db.vehicleModel.findMany({
      where: { makeId, types: { some: { type } } },
      select: { id: true, name: true },
    }),
  );
  return models.sort(byName);
}

async function makeNames(version: string): Promise<string[]> {
  "use cache";
  cacheTag(TAG, `${TAG}:${version}`);
  cacheLife("max");
  const makes = await withCatalog((db) =>
    db.vehicleMake.findMany({ select: { name: true } }),
  );
  return makes.map((m) => m.name).sort((a, b) => a.localeCompare(b, "es"));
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

/** A make's models of a type, by name; none for a make the catalog does not have. */
export async function modelsFor(makeId: string, type: VehicleType) {
  return typeModels(await catalogVersion(), makeId, type);
}

type Saved = FormCatalog["saved"];

/** The lists a vehicle form starts with: the type's makes, and the make's models of it; editing, what was saved; new, every make's name for the browser's suggestions. */
export async function formCatalog(
  ctx: ShopContext,
  v?: { type: string; make: CatalogEntry | null; model: CatalogEntry | null },
): Promise<FormCatalog> {
  const type = isVehicleType(v?.type) ? v.type : null;
  if (!v || !type)
    return {
      makes: null,
      models: null,
      saved: null,
      every: await makeNames(await catalogVersion()),
    };
  const [makes, list] = await Promise.all([
    makesFor(ctx, type),
    v.make ? modelsFor(v.make.id, type) : null,
  ]);
  return {
    makes,
    models: v.make && list ? { makeId: v.make.id, type, list } : null,
    saved: { type, make: v.make, model: v.model },
    every: null,
  };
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
  const same = (a: string | null, b: CatalogEntry | null | undefined) =>
    !!a && !!b && fold(a) === fold(b.name);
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

import "server-only";
import { withShop, type ShopContext } from "@/server/db";
import { makeFits, modelFits, type VehicleType } from "@/lib/customers";
import { fold } from "@/lib/vehicle-form";

// The global make and model catalog (R6), read-only for the app; any member reads it.

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "es");

/** Every make, with what it covers: cars (every type but motorcycles), motorcycles, or both. */
export async function catalogMakes(ctx: ShopContext) {
  const makes = await withShop(ctx, (db) =>
    db.vehicleMake.findMany({
      select: { id: true, name: true, cars: true, motorcycles: true },
    }),
  );
  return makes.sort(byName);
}

/** A make's models, by name; none for a make the catalog does not have. */
export async function modelsOf(ctx: ShopContext, makeId: string) {
  const models = await withShop(ctx, (db) =>
    db.vehicleModel.findMany({
      where: { makeId },
      select: { id: true, name: true, kind: true },
    }),
  );
  return models.sort(byName);
}

/** A make and a model as typed, found in the type's own family of the catalog (folded), else «Otra»/«Otro». */
export async function resolveCatalog(
  ctx: ShopContext,
  typed: {
    type: VehicleType | null;
    make: string | null;
    model: string | null;
  },
) {
  const { type } = typed;
  const make = typed.make?.trim() || null;
  const model = typed.model?.trim() || null;
  const makes = make ? await catalogMakes(ctx) : [];
  const known = make
    ? makes.find(
        (m) => fold(m.name) === fold(make) && (!type || makeFits(m, type)),
      )
    : null;
  const models = known && model ? await modelsOf(ctx, known.id) : [];
  const listed = model
    ? models.find(
        (m) =>
          fold(m.name) === fold(model) && (!type || modelFits(m.kind, type)),
      )
    : null;
  return {
    makeId: known?.id ?? null,
    makeOther: known ? null : make,
    modelId: listed?.id ?? null,
    modelOther: listed ? null : model,
  };
}

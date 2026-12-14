import "server-only";
import { ZodError } from "zod";
import { isVehicleType } from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import { fitsClass, isPlateChoice } from "@/lib/plate-class";
import {
  CustomerErasedError,
  DuplicatePlateError,
  withShop,
} from "@/server/db";
import type { Existing } from "@/shared/result";
import { resolveCatalog } from "./catalog";
import { NotFoundError, SameOwnerError } from "./errors";
import type { VehicleInput } from "./schemas";
import {
  changeVehicleOwner,
  createVehicle,
  plateHolder,
  updateVehicle,
} from "./vehicles";

// The vehicle forms (F2-E) as the module's input, and their refusals as codes (src/lib/vehicle-form.ts).

type Form = Record<string, string>;
type Ctx = Parameters<typeof createVehicle>[0];
type FormAnswer =
  | { ok: true; id: string; reception?: { id: string; step: number } }
  | { ok: false; codes: string[]; existing?: Existing };

const text = (v: string | undefined) => (v?.trim() ? v : null);
// A year is digits; anything else is a year the schema refuses.
const year = (v: string | undefined) =>
  !v?.trim() ? null : /^\s*[0-9]{1,4}\s*$/.test(v) ? Number(v) : 0;

// A model with no make is said apart from a long one; the plate here too, as the schema checks it only once the rest passes.
function codesOf(e: ZodError, input: VehicleInput) {
  const makeless = !input.makeId && !input.makeOther;
  const plate = input.noPlate ? "plate.libre" : "plate";
  const codes = e.issues.map((issue) => {
    const field = String(issue.path[0] ?? "");
    if (field === "plate") return plate;
    if (field === "makeId" || field === "makeOther") return "make";
    if (field === "modelOther" && makeless) return "model.sin-marca";
    if (field === "modelId" || field === "modelOther") return "model";
    return field;
  });
  if (!plateKey(input.plate, input.noPlate)) codes.unshift(plate);
  return [...new Set(codes)];
}

/** Adds a vehicle to a customer, or saves the whole form of one; make and model by name (R6). `receive`: its reception starts with it (F2-F). */
export async function saveVehicleForm(
  ctx: Ctx,
  target: { customerId: string } | { vehicleId: string },
  form: Form,
  { receive = false } = {},
): Promise<FormAnswer> {
  let input: VehicleInput | null = null;
  try {
    const type = text(form.type);
    const catalog = await resolveCatalog(ctx, {
      type: isVehicleType(type) ? type : null,
      make: text(form.make),
      model: text(form.model),
    });
    input = {
      plate: form.plate ?? "",
      noPlate: form.noPlate === "on",
      type: type as VehicleInput["type"],
      ...catalog,
      year: year(form.year),
      color: (text(form.color) as VehicleInput["color"]) ?? null,
      vin: text(form.vin),
      fuel: (text(form.fuel) as VehicleInput["fuel"]) ?? null,
      engine: text(form.engine),
    };
    // The class chosen beside the plate (F2-F3); sent only with the scripts, the plate alone without them.
    const cls = form.plateClass;
    if (
      !input.noPlate &&
      isPlateChoice(cls) &&
      input.plate.trim() &&
      !fitsClass(input.plate, cls)
    )
      return { ok: false, codes: [`plate.clase.${cls}`] };
    if ("customerId" in target)
      return {
        ok: true,
        ...(await createVehicle(
          ctx,
          { ...input, customerId: target.customerId },
          { receive },
        )),
      };
    await updateVehicle(ctx, target.vehicleId, input);
    return { ok: true, id: target.vehicleId };
  } catch (e) {
    if (e instanceof ZodError && input)
      return { ok: false, codes: codesOf(e, input) };
    if (e instanceof DuplicatePlateError) {
      const id = e.existing;
      const name = id ? await withShop(ctx, (db) => plateHolder(db, id)) : null;
      return {
        ok: false,
        codes: ["plate.repetido"],
        ...(id && { existing: { field: "plate", id, name } }),
      };
    }
    if (e instanceof NotFoundError)
      return {
        ok: false,
        codes: [e.what === "customer" ? "cliente.no-esta" : "vehiculo.no-esta"],
      };
    if (e instanceof CustomerErasedError)
      return { ok: false, codes: ["cliente.borrado"] };
    throw e;
  }
}

/** Moves a vehicle to another customer of the shop; the refusals are said at the choice. */
export async function changeOwnerForm(
  ctx: Ctx,
  vehicleId: string,
  ownerId: string,
): Promise<FormAnswer> {
  if (!ownerId.trim()) return { ok: false, codes: ["ownerId"] };
  try {
    await changeVehicleOwner(ctx, vehicleId, ownerId);
    return { ok: true, id: vehicleId };
  } catch (e) {
    if (e instanceof SameOwnerError)
      return { ok: false, codes: ["ownerId.mismo"] };
    if (e instanceof CustomerErasedError)
      return { ok: false, codes: ["ownerId.borrado"] };
    if (e instanceof NotFoundError)
      return {
        ok: false,
        codes: [e.what === "customer" ? "ownerId.no-esta" : "vehiculo.no-esta"],
      };
    throw e;
  }
}

"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { VEHICLE_TYPES } from "@/lib/customers";
import type { FlashCode } from "@/lib/flash";
import { plateKey } from "@/lib/normalize";
import {
  ownerChangeHref,
  ownerReturn,
  receptionVehicleHref,
  resumeHref,
} from "@/lib/reception";
import { vehicleFieldErrors } from "@/lib/vehicle-form";
import { Refusal, shopAction } from "@/server/actions/build";
import { makesFor, modelsFor } from "@/server/modules/customers/catalog";
import {
  changeOwnerForm,
  saveVehicleForm,
} from "@/server/modules/customers/vehicle-form";
import { plateRepeat } from "@/server/modules/customers/vehicles";

// New and edit vehicle, and «Cambiar dueño» (F2-E): the module checks the fields; a refusal says each at its field, before the scripts too.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());
const id = (form: FormData, name: string) => {
  const v = String(form.get(name) ?? "");
  return UUID.test(v) ? v : null;
};

// Reception's new vehicle (F2-F) comes back to its own page, with the plate the person sent and the owner chosen, if any.
function receptionPage(form: FormData, customer: string | null) {
  const sent = String(form.get("plate") ?? "");
  return receptionVehicleHref(plateKey(sent) ?? plateKey(sent, true), customer);
}

// The form's own page, by what was sent; a customer or vehicle no longer there lands on Clientes.
function formPage(form: FormData) {
  if (form.has("vehicleId")) {
    const v = id(form, "vehicleId");
    return v && `/app/vehiculos/${v}/editar`;
  }
  const c = id(form, "customerId");
  if (form.get("recibir") === "on") return receptionPage(form, c);
  return c && `/app/clientes/${c}/vehiculos/nuevo`;
}
// «Cambiar dueño»'s page with the choice and the search it came from, so its card or list and its problem show again.
function ownerPage(form: FormData) {
  const v = id(form, "vehicleId");
  const q = String(form.get("q") ?? "").trim();
  const dueno = id(form, "ownerId");
  return (
    v &&
    ownerChangeHref(
      v,
      ownerReturn(form.get("volver")),
      dueno ? { dueno } : q ? { q } : {},
    )
  );
}
const GONE: Partial<Record<string, string>> = {
  "cliente.no-esta": "/app/clientes?aviso=cliente-no-esta",
  "vehiculo.no-esta": "/app/clientes?aviso=vehiculo-no-esta",
};
const gone = (refusal: Refusal | null) => GONE[refusal?.options.reason ?? ""];

function refuse(answer: {
  codes: string[];
  existing?: { field: string; id: string; name: string | null };
}): never {
  const fieldErrors = vehicleFieldErrors(answer.codes, answer.existing);
  throw new Refusal(Object.values(fieldErrors)[0] ?? "", {
    fieldErrors,
    reason: answer.codes.join(","),
    ...(answer.existing && { existing: answer.existing }),
  });
}
const done = (vehicle: string, flash: FlashCode): never =>
  redirect(`/app/vehiculos/${vehicle}?aviso=${flash}`);

// Reception's owner is a field of its vehicle's form (F2-F2): one missing, gone or erased is said at «Dueño».
const AT_OWNER: Partial<Record<string, string>> = {
  "cliente.no-esta": "customerId.no-esta",
  "cliente.borrado": "customerId.borrado",
};

export const createVehicleAction = shopAction(
  {
    schema: sent,
    once: "vehicle",
    page: formPage,
    refused: gone,
    reload: true,
  },
  async (form, { ctx }) => {
    const receive = form.recibir === "on";
    if (receive && !UUID.test(form.customerId ?? ""))
      refuse({ codes: ["customerId"] });
    const answer = await saveVehicleForm(
      ctx,
      { customerId: form.customerId ?? "" },
      form,
      { receive },
    );
    if (!answer.ok)
      return refuse(
        receive
          ? { ...answer, codes: answer.codes.map((c) => AT_OWNER[c] ?? c) }
          : answer,
      );
    return answer.reception
      ? redirect(resumeHref(answer.reception.id, answer.reception.step))
      : done(answer.id, "vehiculo-agregado");
  },
);

export const updateVehicleAction = shopAction(
  {
    schema: sent,
    page: formPage,
    refused: gone,
    reload: true,
    // Refused as stale, the page brings what was saved meanwhile.
    revalidate: [["/app/vehiculos/[id]/editar", "page"]],
  },
  async (form, { ctx }) => {
    const vehicleId = form.vehicleId ?? "";
    if (!UUID.test(vehicleId)) refuse({ codes: ["vehiculo.no-esta"] });
    const answer = await saveVehicleForm(ctx, { vehicleId }, form);
    return answer.ok ? done(answer.id, "vehiculo-guardado") : refuse(answer);
  },
);

export const changeOwnerAction = shopAction(
  {
    schema: sent,
    once: "owner",
    page: ownerPage,
    refused: gone,
    revalidate: [
      ["/app/vehiculos/[id]/dueno", "page"],
      ["/app/recibir", "layout"],
    ],
  },
  async (form, { ctx }) => {
    const vehicleId = form.vehicleId ?? "";
    if (!UUID.test(vehicleId)) refuse({ codes: ["vehiculo.no-esta"] });
    const answer = await changeOwnerForm(
      ctx,
      vehicleId,
      form.ownerId ?? "",
      form.base_ownerId ?? "",
    );
    if (!answer.ok) return refuse(answer);
    // Changed from a reception's step 2 (F2-F): back to it.
    const volver = ownerReturn(form.volver);
    return volver
      ? redirect(`${volver}&aviso=dueno-cambiado`)
      : done(answer.id, "dueno-cambiado");
  },
);

const blank = (v: unknown) => (v === "" ? undefined : v);

// The plate's live check (docs/forms.md, "Live checks"): the vehicle of this shop that already has it.
export const checkPlateAction = shopAction(
  {
    schema: z.object({
      plate: z.string().max(40),
      noPlate: z.preprocess(blank, z.literal("on").optional()),
      vehicleId: z.preprocess(blank, z.uuid().optional()),
    }),
  },
  async (input, { ctx }) =>
    plateRepeat(ctx, {
      plate: input.plate,
      noPlate: input.noPlate === "on",
      except: input.vehicleId,
    }),
);

// A type's makes and a make's models of a type, for the form's lists: one small answer each, for any member (docs/f2.md, F2-G3).
export const makesAction = shopAction(
  { schema: z.object({ type: z.enum(VEHICLE_TYPES) }) },
  async (input, { ctx }) => makesFor(ctx, input.type),
);
export const modelsAction = shopAction(
  {
    schema: z.object({
      makeId: z.string().max(60),
      type: z.enum(VEHICLE_TYPES),
    }),
  },
  async (input) => modelsFor(input.makeId, input.type),
);

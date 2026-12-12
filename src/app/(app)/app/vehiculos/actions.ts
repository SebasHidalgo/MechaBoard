"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { FlashCode } from "@/lib/flash";
import { plateKey } from "@/lib/normalize";
import { ownerReturn, receptionVehicleHref, resumeHref } from "@/lib/reception";
import { vehicleFieldErrors } from "@/lib/vehicle-form";
import { Refusal, shopAction } from "@/server/actions/build";
import { modelsOf } from "@/server/modules/customers/catalog";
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

// Reception's new vehicle (F2-F) comes back to its own page, with the plate the person sent.
function receptionPage(form: FormData, customer: string) {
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
  if (c && form.get("recibir") === "on") return receptionPage(form, c);
  return c && `/app/clientes/${c}/vehiculos/nuevo`;
}
// «Cambiar dueño»'s page with the search the choice came from, so its list and its problem show again.
function ownerPage(form: FormData) {
  const v = id(form, "vehicleId");
  const volver = ownerReturn(form.get("volver"));
  const q = String(form.get("q") ?? "").trim();
  const search = new URLSearchParams({
    ...(volver && { volver }),
    ...(q && { q }),
  }).toString();
  return v && `/app/vehiculos/${v}/dueno${search ? `?${search}` : ""}`;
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

export const createVehicleAction = shopAction(
  { schema: sent, once: "vehicle", page: formPage, refused: gone },
  async (form, { ctx }) => {
    const answer = await saveVehicleForm(
      ctx,
      { customerId: form.customerId ?? "" },
      form,
      { receive: form.recibir === "on" },
    );
    if (!answer.ok) return refuse(answer);
    return answer.reception
      ? redirect(resumeHref(answer.reception.id, answer.reception.step))
      : done(answer.id, "vehiculo-agregado");
  },
);

export const updateVehicleAction = shopAction(
  { schema: sent, page: formPage, refused: gone },
  async (form, { ctx }) => {
    const vehicleId = form.vehicleId ?? "";
    if (!UUID.test(vehicleId)) refuse({ codes: ["vehiculo.no-esta"] });
    const answer = await saveVehicleForm(ctx, { vehicleId }, form);
    return answer.ok ? done(answer.id, "vehiculo-guardado") : refuse(answer);
  },
);

export const changeOwnerAction = shopAction(
  { schema: sent, once: "owner", page: ownerPage, refused: gone },
  async (form, { ctx }) => {
    const vehicleId = form.vehicleId ?? "";
    if (!UUID.test(vehicleId)) refuse({ codes: ["vehiculo.no-esta"] });
    const answer = await changeOwnerForm(ctx, vehicleId, form.ownerId ?? "");
    if (!answer.ok) return refuse(answer);
    // Changed from a reception's step 2 (F2-F): back to it.
    const volver = ownerReturn(form.volver);
    return volver
      ? redirect(`${volver}?aviso=dueno-cambiado`)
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

// A make's models for the form's list, read by any member (docs/f2.md, F2-E).
export const modelsAction = shopAction(
  { schema: z.object({ makeId: z.string().max(60) }) },
  async (input, { ctx }) => modelsOf(ctx, input.makeId),
);

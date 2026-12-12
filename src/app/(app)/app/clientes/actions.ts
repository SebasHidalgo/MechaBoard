"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { customerFieldErrors } from "@/lib/customer-form";
import { ID_TYPES } from "@/lib/customers";
import type { FlashCode } from "@/lib/flash";
import { plateKey } from "@/lib/normalize";
import { receptionVehicleHref } from "@/lib/reception";
import { Refusal, shopAction } from "@/server/actions/build";
import { liveRepeat } from "@/server/modules/customers/customers";
import { saveCustomerForm } from "@/server/modules/customers/form";

// New and edit customer (F2-D): the module checks the fields; a refusal says each at its field, before the scripts too.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());

// The plate reception's search did not find (F2-F), when the form came from there.
function receivePlate(form: FormData | Record<string, string>) {
  const sent = String(
    (form instanceof FormData ? form.get("recibir") : form.recibir) ?? "",
  );
  return sent ? (plateKey(sent) ?? plateKey(sent, true)) : null;
}

// The form's own page, by what was sent; a customer no longer there lands on the list.
function formPage(form: FormData) {
  const id = String(form.get("customerId") ?? "");
  const plate = receivePlate(form);
  if (!form.has("customerId") && plate)
    return `/app/recibir/nuevo/cliente?${new URLSearchParams({ placa: plate })}`;
  if (!form.has("customerId")) return "/app/clientes/nuevo";
  return UUID.test(id) ? `/app/clientes/${id}/editar` : null;
}
const gone = (refusal: Refusal | null) =>
  refusal?.options.reason === "cliente.no-esta"
    ? "/app/clientes?aviso=cliente-no-esta"
    : undefined;

async function save(
  form: Record<string, string>,
  ctx: Parameters<typeof saveCustomerForm>[0],
  customerId: string | null,
  done: FlashCode,
) {
  const answer = await saveCustomerForm(ctx, customerId, form);
  const plate = customerId ? null : receivePlate(form);
  if (answer.ok && plate)
    redirect(`${receptionVehicleHref(plate, answer.id)}&aviso=${done}`);
  if (answer.ok) redirect(`/app/clientes/${answer.id}?aviso=${done}`);
  const fieldErrors = customerFieldErrors(answer.codes, answer.existing);
  throw new Refusal(Object.values(fieldErrors)[0] ?? "", {
    fieldErrors,
    reason: answer.codes.join(","),
    ...(answer.existing && { existing: answer.existing }),
  });
}

export const createCustomerAction = shopAction(
  { schema: sent, once: "customer", page: formPage },
  async (form, { ctx }) => save(form, ctx, null, "cliente-agregado"),
);

export const updateCustomerAction = shopAction(
  { schema: sent, page: formPage, refused: gone },
  async (form, { ctx }) => {
    const id = form.customerId ?? "";
    if (!UUID.test(id))
      throw new Refusal(
        customerFieldErrors(["cliente.no-esta"]).cliente ?? "",
        { reason: "cliente.no-esta" },
      );
    return save(form, ctx, id, "cliente-guardado");
  },
);

const blank = (v: unknown) => (v === "" ? undefined : v);

// The form's live check (docs/forms.md, "Live checks"): who already has what was just typed, in this shop.
export const checkRepeatAction = shopAction(
  {
    schema: z.object({
      phone: z.preprocess(blank, z.string().max(40).optional()),
      idType: z.preprocess(blank, z.enum(ID_TYPES).optional()),
      idNumber: z.preprocess(blank, z.string().max(40).optional()),
      customerId: z.preprocess(blank, z.uuid().optional()),
    }),
  },
  async (input, { ctx }) =>
    liveRepeat(ctx, {
      phone: input.phone,
      idType: input.idType,
      idNumber: input.idNumber,
      except: input.customerId,
    }),
);

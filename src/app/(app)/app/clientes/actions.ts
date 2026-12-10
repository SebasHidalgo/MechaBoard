"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { customerFieldErrors } from "@/lib/customer-form";
import type { FlashCode } from "@/lib/flash";
import { Refusal, shopAction } from "@/server/actions/build";
import { saveCustomerForm } from "@/server/modules/customers/form";

// New and edit customer (F2-D): the module checks the fields; a refusal says each at its field, before the scripts too.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());

// The form's own page, by what was sent; anything else lands on the list.
function formPage(form: FormData) {
  const id = String(form.get("customerId") ?? "");
  if (!form.has("customerId")) return "/app/clientes/nuevo";
  return UUID.test(id) ? `/app/clientes/${id}/editar` : null;
}

// Before the scripts the page cannot show an answer in place: its codes travel in the address, never a value.
function refusedTo(refusal: Refusal, form: FormData) {
  const page = formPage(form);
  const { existing, reason } = refusal.options;
  if (!page || reason === "cliente.no-esta")
    return "/app/clientes?aviso=cliente-no-esta";
  if (existing) return `${page}?repetido=${existing.field}.${existing.id}`;
  return reason ? `${page}?campos=${reason}` : page;
}

async function save(
  form: Record<string, string>,
  ctx: Parameters<typeof saveCustomerForm>[0],
  customerId: string | null,
  done: FlashCode,
) {
  const answer = await saveCustomerForm(ctx, customerId, form);
  if (answer.ok) redirect(`/app/clientes/${answer.id}?aviso=${done}`);
  const fieldErrors = customerFieldErrors(answer.codes, answer.existing);
  throw new Refusal(Object.values(fieldErrors)[0] ?? "", {
    fieldErrors,
    reason: answer.codes.join(","),
    ...(answer.existing && { existing: answer.existing }),
  });
}

export const createCustomerAction = shopAction(
  { schema: sent, once: "customer", refused: refusedTo },
  async (form, { ctx }) => save(form, ctx, null, "cliente-agregado"),
);

export const updateCustomerAction = shopAction(
  { schema: sent, refused: refusedTo },
  async (form, { ctx }) => {
    const id = form.customerId ?? "";
    if (!UUID.test(id))
      throw new Refusal(
        customerFieldErrors(["cliente.no-esta"]).cliente ?? "",
        {
          reason: "cliente.no-esta",
        },
      );
    return save(form, ctx, id, "cliente-guardado");
  },
);

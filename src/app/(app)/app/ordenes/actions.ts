"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FlashCode } from "@/lib/flash";
import {
  DELIVERED_TO_MAX,
  deliverHref,
  MOVE_REASON_MAX,
  orderHref,
  orderNumber,
  sendBackHref,
} from "@/lib/orders";
import { Refusal, shopAction } from "@/server/actions/build";
import { moveOrder } from "@/server/modules/orders/orders";
import { COULD_NOT_SAVE } from "@/server/modules/shops/messages";
import type { OrderMove } from "@/shared/order-moves";
import type { OrderState } from "@/lib/tokens";

// An order moved (docs/f3.md, "The moves"): in place from its page, or from the page that asks who takes the vehicle or why.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());

// What each move says once done.
const AHEAD: Partial<Record<OrderState, FlashCode>> = {
  diagnostico: "orden-diagnostico",
  aprobacion: "orden-aprobacion",
  reparacion: "orden-reparacion",
  listo: "orden-lista",
};
const DONE: Record<OrderMove, (to: string) => FlashCode> = {
  advance: (to) => AHEAD[to as OrderState] ?? "orden-lista",
  approve: () => "orden-reparacion",
  deliver: () => "orden-entregada",
  early: () => "orden-entregada",
  back: () => "orden-devuelta",
  reopen: () => "orden-reabierta",
};

const FIELD_ERRORS: Record<string, string> = {
  deliveredTo: "Escriba o elija quién se lleva el vehículo.",
  "deliveredTo.largo": `Escriba ${DELIVERED_TO_MAX} caracteres o menos.`,
  reason: "Escriba el motivo.",
  "reason.largo": `Escriba ${MOVE_REASON_MAX} caracteres o menos.`,
};
// Answers that belong to no field: the page is drawn again as it is now.
const SAID: Record<string, string> = {
  "orden.no-esta": "Esa orden no está en el taller.",
  "orden.anulada": "Esta orden está anulada con su recepción: ya no cambia.",
  "orden.paso": "La orden ya no está en ese paso. Así está ahora.",
  "orden.plazo":
    "Una entrega se reabre solo el día en que se hizo, y ese día ya pasó.",
  "cliente.borrado":
    "Los datos del cliente de esta orden se borraron: ya no cambia.",
};

// The page a form without scripts comes back to.
const pageOf = (form: FormData) => {
  const id = String(form.get("orderId") ?? "");
  if (!UUID.test(id)) return null;
  const from = form.get("from");
  return from === "entregar"
    ? deliverHref(id)
    : from === "devolver"
      ? sendBackHref(id)
      : orderHref(id);
};

// The order's own pages, and its reception's, which says its state.
const PAGES: [string, "page"][] = [
  ["/app/ordenes/[id]", "page"],
  ["/app/ordenes/[id]/entregar", "page"],
  ["/app/ordenes/[id]/devolver", "page"],
  ["/app/recepciones/[id]", "page"],
];

export const moveOrderAction = shopAction(
  {
    schema: sent,
    once: "orderMove",
    revalidate: PAGES,
    page: pageOf,
    after: (done: FlashCode, form) =>
      `${orderHref(form.orderId ?? "")}?aviso=${done}`,
  },
  async (form, { ctx }): Promise<FlashCode> => {
    const id = form.orderId ?? "";
    const answer = await moveOrder(ctx, id, {
      ...form,
      // One tap on the customer's name, or another person's written.
      deliveredTo:
        form.who === "cliente"
          ? form.customerName
          : form.who === "otra"
            ? form.deliveredTo
            : "",
    });
    if (!answer.ok) {
      const code = answer.codes[0];
      const said =
        answer.said ??
        (answer.order
          ? `El vehículo ya volvió: está en la orden ${orderNumber(answer.order)}. Esta entrega no se reabre.`
          : SAID[code]);
      if (said)
        throw new Refusal(said, {
          reason: code,
          rowChanged: true,
          tone: "warning",
        });
      const fieldErrors = Object.fromEntries(
        answer.codes.flatMap((c) =>
          FIELD_ERRORS[c]
            ? [
                [
                  c === "deliveredTo" && !form.who ? "who" : c.split(".")[0],
                  FIELD_ERRORS[c],
                ],
              ]
            : [],
        ),
      );
      throw new Refusal(Object.values(fieldErrors)[0] ?? COULD_NOT_SAVE, {
        fieldErrors,
        reason: answer.codes.join(","),
      });
    }
    const done = DONE[answer.move](form.to ?? "");
    // From a page of its own, back to the order; from the order, in place.
    if (form.from) {
      for (const page of PAGES) revalidatePath(...page);
      redirect(`${orderHref(id)}?aviso=${done}`);
    }
    return done;
  },
);

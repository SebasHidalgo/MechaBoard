import { crDay } from "./acceptance";
import type { OrderState } from "./tokens";

// A work order in words (docs/f3.md): its number, its pages, its states, its history.

/** OT-0142: its reception's number, never one of its own (R1). */
export const orderNumber = (n: number) => `OT-${String(n).padStart(4, "0")}`;

export const orderHref = (id: string) => `/app/ordenes/${id}`;
export const deliverHref = (id: string) => `/app/ordenes/${id}/entregar`;
export const sendBackHref = (id: string) => `/app/ordenes/${id}/devolver`;

/** As the database takes them (work_order_events). */
export const DELIVERED_TO_MAX = 120;
export const MOVE_REASON_MAX = 300;

export const ORDER_STATE_LABEL: Record<OrderState, string> = {
  recibido: "Recibido",
  diagnostico: "Diagnóstico",
  aprobacion: "Esperando aprobación",
  reparacion: "En reparación",
  listo: "Listo",
  entregado: "Entregado",
};
const named = (s: OrderState | null) => `«${s ? ORDER_STATE_LABEL[s] : ""}»`;

/** «Qué sigue»: what each open state waits for, and the one step that ends it. */
export const NEXT_STEP: Record<
  Exclude<OrderState, "entregado">,
  { waits: string; label: string; pending: string }
> = {
  recibido: {
    waits: "Falta revisarlo",
    label: "Empezar diagnóstico",
    pending: "Empezando…",
  },
  diagnostico: {
    waits: "Falta terminar el diagnóstico",
    label: "Terminar diagnóstico",
    pending: "Terminando…",
  },
  aprobacion: {
    waits: "Falta que el cliente apruebe",
    label: "Empezar reparación",
    pending: "Empezando…",
  },
  reparacion: {
    waits: "Falta terminar la reparación",
    label: "Dejar lista",
    pending: "Guardando…",
  },
  listo: {
    waits: "Lista: falta que vengan por ella",
    label: "Entregar",
    pending: "Entregando…",
  },
};

export type OrderEvent = {
  action: string;
  from: OrderState | null;
  to: OrderState | null;
  by: string | null;
  // Who takes the vehicle, and why it moved; none once erased, or kept out of this role's sight.
  deliveredTo: string | null;
  reason: string | null;
};

const GONE = "Alguien que ya no está";

/** What happened, in a sentence with who did it. */
export function eventSaid(e: OrderEvent): string {
  const by = e.by ?? GONE;
  switch (e.action) {
    case "created":
      return e.by
        ? `${e.by} recibió el vehículo y se abrió la orden.`
        : "Se recibió el vehículo y se abrió la orden.";
    case "moved":
      return `${by} la pasó de ${named(e.from)} a ${named(e.to)}.`;
    case "delivered": {
      const whom = e.deliveredTo ? ` a ${e.deliveredTo}` : "";
      return e.from === "listo"
        ? `${by} entregó el vehículo${whom}.`
        : `${by} entregó el vehículo${whom} antes de terminar, desde ${named(e.from)}.`;
    }
    case "sent_back":
      return `${by} la devolvió de ${named(e.from)} a ${named(e.to)}.`;
    case "reopened":
      return `${by} reabrió la entrega: volvió a ${named(e.to)}.`;
    case "voided":
      return `${by} anuló la recepción, y con ella la orden.`;
    default:
      return "";
  }
}

/** What someone did while this page still showed the order as it was: who moved it, and to what. */
export function movedSaid(
  e: Pick<OrderEvent, "action" | "to" | "by">,
  mine: boolean,
): string {
  const by = mine ? "Usted" : (e.by ?? "Otra persona");
  const did =
    e.action === "delivered"
      ? "ya la entregó"
      : e.action === "sent_back"
        ? `la devolvió a ${named(e.to)}`
        : e.action === "reopened"
          ? `reabrió la entrega y está en ${named(e.to)}`
          : e.action === "voided"
            ? "anuló su recepción, y con ella la orden"
            : `ya la pasó a ${named(e.to)}`;
  return `${by} ${did}. Así está ahora.`;
}

/** A delivery is reopened the day it was made, in Costa Rica (R7). */
export const sameDay = (since: Date, now: Date) => crDay(since) === crDay(now);

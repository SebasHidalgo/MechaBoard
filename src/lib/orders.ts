import { crDay } from "./acceptance";
import type { OrderState } from "./tokens";

// A work order in words (docs/f3.md): its number, its pages, its states, its history.

/** OT-0142: its reception's number, never one of its own (R1). */
export const orderNumber = (n: number) => `OT-${String(n).padStart(4, "0")}`;

export const orderHref = (id: string) => `/app/ordenes/${id}`;
export const deliverHref = (id: string) => `/app/ordenes/${id}/entregar`;
export const sendBackHref = (id: string) => `/app/ordenes/${id}/devolver`;
export const assignHref = (id: string) => `/app/ordenes/${id}/asignar`;

export const ordersShown = (n: number) =>
  n === 1 ? "1 orden" : `${n} órdenes`;

/** What leaving the shop does to the open orders someone has (R16); nothing with none. */
export const leavesOrders = (who: string, n: number) =>
  n === 0
    ? ""
    : n === 1
      ? ` ${who} tiene 1 orden abierta a cargo, que queda sin asignar.`
      : ` ${who} tiene ${n} órdenes abiertas a cargo, que quedan sin asignar.`;

/** «Sin asignar» as the form sends it: never an empty choice. */
export const NOBODY = "nadie";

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
    waits: "Listo: falta que vengan por el vehículo",
    label: "Entregar",
    pending: "Entregando…",
  },
};

type OrderEvent = {
  action: string;
  from: OrderState | null;
  to: OrderState | null;
  by: string | null;
  // Who takes the vehicle, and why it moved; none once erased, or kept out of this role's sight.
  deliveredTo: string | null;
  reason: string | null;
  // Who has it after an assignment, and who had it, as they were called then; null for nobody.
  given: string | null;
  had: string | null;
  // What they did was to themselves: took it, let go of it, or left the shop.
  own: boolean;
};

const GONE = "Alguien que ya no está";
const LEFT = "ya no está en el taller";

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
      return `${by} reabrió la entrega: volvió a ${named(e.to)}.${e.had ? ` Quedó sin asignar: la tenía ${e.had}.` : ""}`;
    case "voided":
      return `${by} anuló la recepción, y con ella la orden.`;
    case "assigned": {
      const had = e.had ? ` La tenía ${e.had}.` : "";
      return e.own
        ? `${by} tomó la orden.${had}`
        : `${by} le asignó la orden a ${e.given}.${had}`;
    }
    case "unassigned":
      return e.own
        ? `${by} dejó la orden, que tenía a cargo: quedó sin asignar.`
        : `${by} dejó la orden sin asignar. La tenía ${e.had}.`;
    case "mechanic_left":
      return e.own
        ? `${by} salió del taller: la orden quedó sin asignar.`
        : e.by
          ? `${by} quitó a ${e.had} del taller: la orden quedó sin asignar.`
          : `${e.had} ${LEFT}: la orden quedó sin asignar.`;
    default:
      return "";
  }
}

type Meanwhile = Pick<
  OrderEvent,
  "action" | "to" | "by" | "given" | "had" | "own"
>;
function did(e: Meanwhile, toMe: boolean): string {
  switch (e.action) {
    case "delivered":
      return "ya la entregó";
    case "sent_back":
      return `la devolvió a ${named(e.to)}`;
    case "reopened":
      return `reabrió la entrega y está en ${named(e.to)}`;
    case "voided":
      return "anuló su recepción, y con ella la orden";
    case "assigned":
      return e.own
        ? "ya la tomó"
        : `se la asignó a ${toMe ? "usted" : e.given}`;
    case "unassigned":
      return "la dejó sin asignar";
    default:
      return `ya la pasó a ${named(e.to)}`;
  }
}
/** What someone did while this page still showed the order as it was: who moved it and to what, or who has it now; `mine`, the reader did it; `toMe`, they have it. */
export function movedSaid(
  e: Meanwhile,
  { mine, toMe = false }: { mine: boolean; toMe?: boolean },
): string {
  const said =
    e.action === "mechanic_left"
      ? `${e.had} ${LEFT}, y la orden quedó sin asignar`
      : `${mine ? "Usted" : (e.by ?? "Otra persona")} ${did(e, toMe)}`;
  return `${said}. Así está ahora.`;
}

/** A delivery is reopened the day it was made, in Costa Rica (R7). */
export const sameDay = (since: Date, now: Date) => crDay(since) === crDay(now);

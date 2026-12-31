"use client";

import { useSyncExternalStore } from "react";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import {
  type Job,
  NOW,
  type Order,
  PAUSES,
  type Pause,
  people,
  person,
  type Role,
  seed,
  WAYS,
  type Way,
  when,
} from "./data";

// Everything a tap changes lives in this page's memory: a reload starts over, and nothing is saved.
type Demo = {
  role: Role;
  orders: Order[];
  // Who entered with their PIN on the shop's device (R20).
  inside: string | null;
  wrong: Record<string, number>;
};
const START: Demo = { role: "dueno", orders: seed, inside: null, wrong: {} };
let demo = START;
const listeners = new Set<() => void>();
const set = (next: Partial<Demo>) => {
  demo = { ...demo, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useDemo = () =>
  useSyncExternalStore(
    subscribe,
    () => demo,
    () => START,
  );

export type Acting = { id: string; role: Role; device: boolean };
const byRole = (role: Role) => people.find((p) => p.role === role)!;
/** Who acts: the role chosen in «Ver como», or whoever entered their PIN on the device. */
export function useActing(device: boolean): Acting {
  const d = useDemo();
  if (device) return { id: d.inside ?? "tono", role: "mecanico", device };
  return { id: byRole(d.role).id, role: d.role, device };
}

export const setRole = (role: Role) => set({ role });
export const leave = () => set({ inside: null });

// The demo's one PIN, said on its screen.
export const DEMO_PIN = "4826";
export const TRIES = 5;
export function tryPin(id: string, pin: string) {
  if (pin === DEMO_PIN) {
    set({ inside: id, wrong: { ...demo.wrong, [id]: 0 } });
    return true;
  }
  set({ wrong: { ...demo.wrong, [id]: (demo.wrong[id] ?? 0) + 1 } });
  return false;
}

/** The office moves everything; the mechanic, what is theirs or nobody's (R4, R12). */
export const isOffice = (role: Role) => role !== "mecanico";
export const mayWork = (a: Acting, o: Order) =>
  isOffice(a.role) || o.mechanic === a.id;

function change(a: Acting, n: number, text: string, next: Partial<Order>) {
  set({
    orders: demo.orders.map((o) =>
      o.n === n
        ? {
            ...o,
            ...next,
            history: [
              { at: NOW, by: a.id, text, device: a.device || undefined },
              ...o.history,
            ],
          }
        : o,
    ),
  });
}
const find = (n: number) => demo.orders.find((o) => o.n === n)!;
const enter = (o: Order, state: OrderState) => ({
  state,
  path: { ...o.path, [state]: NOW },
});
const plural = (k: number, one: string, many: string) =>
  `${k} ${k === 1 ? one : many}`;

export function take(a: Acting, n: number) {
  change(a, n, "Tomó la orden.", { mechanic: a.id });
}
export function assign(a: Acting, n: number, to: string | null) {
  change(
    a,
    n,
    to ? `Se la asignó a ${person(to)!.name}.` : "La dejó sin asignar.",
    { mechanic: to },
  );
}
export function start(a: Acting, n: number) {
  change(a, n, "Empezó el diagnóstico.", enter(find(n), "diagnostico"));
}
export function saveJobs(a: Acting, n: number, jobs: Job[], note: string) {
  change(a, n, "Guardó el diagnóstico sin terminarlo.", { jobs, note });
}
type Yes = { who: string; way: Way };
export function finishDiagnosis(
  a: Acting,
  n: number,
  d: { jobs: Job[]; note: string; promised: Date; yes: Yes | null },
) {
  const o = find(n);
  const fresh = d.jobs.filter((j) => j.approved === undefined).length;
  const said = `Terminó el diagnóstico: ${plural(fresh, "trabajo", "trabajos")}, para ${when(d.promised)}`;
  if (d.yes)
    return change(
      a,
      n,
      `${said}. Registró la aprobación de ${d.yes.who} (${WAYS[d.yes.way]}).`,
      {
        ...enter(o, "reparacion"),
        note: d.note,
        promised: d.promised,
        jobs: d.jobs.map((j) => ({ ...j, approved: j.approved ?? true })),
        approval: { ...d.yes, at: NOW },
      },
    );
  change(a, n, `${said}.`, {
    ...enter(o, "aprobacion"),
    note: d.note,
    promised: d.promised,
    jobs: d.jobs,
  });
}
export function approve(
  a: Acting,
  n: number,
  d: { yes: string[]; who: string; way: Way; promised: Date | null },
) {
  const o = find(n);
  const jobs = o.jobs.map((j) =>
    j.approved === undefined ? { ...j, approved: d.yes.includes(j.id) } : j,
  );
  const go = jobs.some((j) => j.approved);
  change(
    a,
    n,
    go
      ? `Registró la aprobación de ${d.who} (${WAYS[d.way]}): ${plural(d.yes.length, "trabajo", "trabajos")}.`
      : `${d.who} no aprobó ningún trabajo (${WAYS[d.way]}). Queda lista para retirar, sin reparar.`,
    {
      ...enter(o, go ? "reparacion" : "listo"),
      jobs,
      unrepaired: !go,
      promised: d.promised ?? o.promised,
      approval: { who: d.who, way: d.way, at: NOW },
    },
  );
}
export function done(a: Acting, n: number, job: string) {
  const o = find(n);
  change(a, n, `Marcó hecho: ${o.jobs.find((j) => j.id === job)!.work}.`, {
    jobs: o.jobs.map((j) =>
      j.id === job ? { ...j, doneBy: a.id, doneAt: NOW } : j,
    ),
  });
}
export function ready(a: Acting, n: number) {
  const o = find(n);
  change(a, n, "La marcó lista.", {
    ...enter(o, "listo"),
    pause: null,
    jobs: o.jobs.map((j) =>
      j.approved && !j.doneAt ? { ...j, doneBy: a.id, doneAt: NOW } : j,
    ),
  });
}
export function pause(a: Acting, n: number, p: Omit<Pause, "since">) {
  const why = PAUSES[p.reason].toLowerCase();
  change(a, n, `La detuvo: ${why}.${p.note ? ` ${p.note}` : ""}`, {
    pause: { ...p, since: NOW },
  });
}
export function resume(a: Acting, n: number) {
  change(a, n, "La puso a andar otra vez.", { pause: null });
}
export function setDate(a: Acting, n: number, promised: Date) {
  change(a, n, `Cambió la fecha estimada: ${when(promised)}.`, { promised });
}
export function notice(a: Acting, n: number) {
  change(a, n, "Preparó el aviso de listo.", {});
}
export function deliver(a: Acting, n: number, who: string, why = "") {
  const o = find(n);
  change(
    a,
    n,
    why
      ? `Se lo entregó a ${who} sin terminar: ${why}`
      : `Se lo entregó a ${who}.`,
    { ...enter(o, "entregado"), pause: null },
  );
}
/** One step back, along the path it came by (R4). */
export function stepBack(o: Order): OrderState | null {
  const here = ORDER_STATES.indexOf(o.state);
  return (
    ORDER_STATES.slice(0, here)
      .reverse()
      .find((s) => o.path[s]) ?? null
  );
}
export function back(a: Acting, n: number, why: string) {
  const o = find(n);
  const to = stepBack(o);
  if (to) change(a, n, `La devolvió un paso: ${why}`, enter(o, to));
}

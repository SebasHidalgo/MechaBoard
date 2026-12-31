"use client";

import { FunnelSimple, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { useId, useState } from "react";
import { ORDER_STATE_META } from "@/components/domain/order-state-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { Card } from "./Card";
import { isLate, type Order, people } from "./data";
import { Sheet } from "./Sheet";

const COLUMNS = ORDER_STATES.filter((s) => s !== "entregado");
// Short names, so the five fit a phone's tiles.
const SHORT: Partial<Record<OrderState, string>> = {
  aprobacion: "Aprobación",
  reparacion: "Reparación",
};
// The soonest due first, so the late ones lead; without a date, by arrival (R9).
const due = (o: Order) => o.promised?.getTime() ?? Infinity;
const byDue = (a: Order, b: Order) =>
  due(a) === due(b) ? a.n - b.n : due(a) - due(b);

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f\s-]/g, "")
    .toLowerCase();

type Only = "todas" | "mias" | "atrasadas" | "detenidas" | "libres";

const toggle =
  "inline-flex min-h-tap cursor-pointer items-center gap-2 rounded-pill border-2 px-3.5 text-app-label font-bold transition-colors duration-(--duration-fast) ease-standard select-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function Board({
  orders,
  me,
  mechanic,
  hrefOf,
  readOnly = false,
}: {
  orders: Order[];
  me: string | null;
  // A mechanic opens it on «Mías» (R12).
  mechanic: boolean;
  hrefOf: (o: Order) => string | null;
  // The device before a PIN: the board alone (R21).
  readOnly?: boolean;
}) {
  const uid = useId();
  const [only, setOnly] = useState<Only>(mechanic ? "mias" : "todas");
  const [who, setWho] = useState("");
  const [words, setWords] = useState("");
  const [filtering, setFiltering] = useState(false);
  const open = orders.filter((o) => o.state !== "entregado");
  const TESTS: Record<Only, (o: Order) => boolean> = {
    todas: () => true,
    mias: (o) => o.mechanic === me,
    atrasadas: isLate,
    detenidas: (o) => !!o.pause,
    libres: (o) => !o.mechanic,
  };
  const asked = plain(words);
  const shown = open
    .filter(TESTS[only])
    .filter((o) => !who || o.mechanic === who)
    .filter(
      (o) =>
        !asked ||
        plain(o.plate).includes(asked) ||
        plain(o.customer).includes(asked),
    )
    .sort(byDue);
  const options: { id: Only; label: string }[] = [
    ...(mechanic ? [{ id: "mias" as const, label: "Mías" }] : []),
    { id: "todas", label: "Todas" },
    { id: "atrasadas", label: "Atrasadas" },
    { id: "detenidas", label: "Detenidas" },
    { id: "libres", label: "Sin asignar" },
  ];
  const active = (only !== "todas" ? 1 : 0) + (who ? 1 : 0) + (asked ? 1 : 0);
  const clear = () => {
    setOnly("todas");
    setWho("");
    setWords("");
  };
  const filters = (where: string) => (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Mostrar">
        {options.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={only === f.id}
            onClick={() => setOnly(f.id)}
            className={cn(
              toggle,
              only === f.id
                ? "border-border-strong bg-surface-inverse text-ink-inverse"
                : "border-border-field bg-surface-raised hover:border-border-strong active:bg-surface-sunken",
            )}
          >
            {f.label}
            <span className="numeric">{open.filter(TESTS[f.id]).length}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 md:flex md:items-end">
        <div className="grid gap-1.5 md:w-60">
          <Label htmlFor={`${uid}${where}-buscar`}>Placa o cliente</Label>
          <div className="relative">
            <MagnifyingGlass
              aria-hidden="true"
              weight="bold"
              className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-muted"
            />
            <Input
              id={`${uid}${where}-buscar`}
              type="search"
              value={words}
              onChange={(e) => setWords(e.target.value)}
              className="pl-11"
            />
          </div>
        </div>
        <div className="grid gap-1.5 md:w-48">
          <Label htmlFor={`${uid}${where}-mecanico`}>Mecánico</Label>
          <select
            id={`${uid}${where}-mecanico`}
            value={who}
            onChange={(e) => setWho(e.target.value)}
            className="min-h-13 w-full rounded-control border-2 border-border-field bg-surface-raised px-3.5 text-app-field hover:border-border-strong"
          >
            <option value="">Todos</option>
            {people
              .filter((p) => p.role === "mecanico")
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </div>
      </div>
    </>
  );
  return (
    <div className="grid gap-5">
      {!readOnly && (
        <div className="hidden flex-wrap items-end justify-between gap-x-6 gap-y-4 md:flex">
          {filters("arriba")}
        </div>
      )}
      <nav
        aria-label="Ir a un estado"
        className="grid grid-cols-3 gap-2 md:hidden"
      >
        {COLUMNS.map((s) => {
          const Icon = ORDER_STATE_META[s].icon;
          return (
            <a
              key={s}
              href={`#${uid}${s}`}
              className="grid min-h-tap-lg content-center gap-0.5 rounded-control border-2 border-border-strong bg-surface-raised px-2.5 py-1.5 active:bg-surface-sunken"
            >
              <span className="flex items-center justify-between">
                <span className="font-display numeric text-app-title leading-none font-extrabold">
                  {shown.filter((o) => o.state === s).length}
                </span>
                <Icon aria-hidden="true" weight="bold" className="size-4.5" />
              </span>
              <span className="text-app-meta font-bold">
                {SHORT[s] ?? ORDER_STATE_META[s].label}
              </span>
            </a>
          );
        })}
        {!readOnly && (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.focus();
              setFiltering(true);
            }}
            className="grid min-h-tap-lg cursor-pointer content-center gap-0.5 rounded-control border-2 border-dashed border-border-field bg-surface-paper px-2.5 py-1.5 text-left active:bg-surface-sunken"
          >
            <span className="flex h-7 items-center justify-between">
              <FunnelSimple
                aria-hidden="true"
                weight="bold"
                className="size-5"
              />
              {active > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-pill bg-surface-inverse px-1.5 numeric text-app-meta font-bold text-ink-inverse">
                  {active}
                </span>
              )}
            </span>
            <span className="text-app-meta font-bold">Filtrar</span>
          </button>
        )}
      </nav>
      <Sheet open={filtering} onOpenChange={setFiltering} title="Filtrar">
        <div className="grid gap-5">
          {filters("hoja")}
          <div className="grid gap-2">
            <Button size="lg" onClick={() => setFiltering(false)}>
              Ver {shown.length} {shown.length === 1 ? "orden" : "órdenes"}
            </Button>
            {active > 0 && (
              <Button variant="ghost" onClick={clear}>
                Quitar filtros
              </Button>
            )}
          </div>
        </div>
      </Sheet>
      {active > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 text-ink-muted">
          <span>
            Se ven {shown.length} de {open.length} órdenes.
          </span>
          <button
            type="button"
            onClick={clear}
            className="inline-flex min-h-tap cursor-pointer items-center font-bold text-ink underline underline-offset-4 hover:no-underline"
          >
            Ver todas
          </button>
        </p>
      )}
      <ol
        aria-label="Columnas de la pizarra"
        className="grid gap-6 md:grid-cols-2 md:gap-0.5 md:overflow-hidden md:rounded-panel md:border-2 md:border-border-strong md:bg-border-subtle lg:grid-cols-3 xl:grid-cols-5"
      >
        {COLUMNS.map((s) => {
          const Icon = ORDER_STATE_META[s].icon;
          const here = shown.filter((o) => o.state === s);
          return (
            <li
              key={s}
              id={`${uid}${s}`}
              className="grid min-w-0 content-start gap-3 md:bg-surface-paper md:p-3"
            >
              <h2 className="flex items-center gap-2 border-b-2 border-border-strong pb-2 font-display text-app-heading font-extrabold md:min-h-12 md:border-b-0 md:pb-0">
                <Icon
                  aria-hidden="true"
                  weight="bold"
                  className="size-5 shrink-0"
                />
                <span className="min-w-0">{ORDER_STATE_META[s].label}</span>
                <span className="ml-auto grid h-7 min-w-7 shrink-0 place-items-center rounded-pill border-2 border-border-strong bg-surface-raised px-2 font-sans numeric text-app-label font-bold">
                  {here.length}
                </span>
              </h2>
              {here.length ? (
                <ul className="grid gap-3">
                  {here.map((o) => (
                    <li key={o.n}>
                      <Card
                        o={o}
                        href={hrefOf(o)}
                        mine={mechanic && o.mechanic === me}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-app-label text-ink-muted">
                  {active ? "Ninguna con ese filtro." : "Ninguna por ahora."}
                </p>
              )}
            </li>
          );
        })}
        {/* From 1024 px the five leave a sixth cell in three columns. */}
        <li
          aria-hidden="true"
          className="hidden bg-surface-paper md:block xl:hidden"
        />
      </ol>
    </div>
  );
}

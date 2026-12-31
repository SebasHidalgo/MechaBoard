"use client";

import { ArrowLeft, Flask } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { BASE, type Role } from "./data";
import { DecisionBody } from "./Decision";
import { type Decision, decision } from "./decisions";
import { Sheet } from "./Sheet";
import { setRole, useDemo } from "./store";

const ROLES: { id: Role; label: string }[] = [
  { id: "dueno", label: "Dueño" },
  { id: "administracion", label: "Administración" },
  { id: "recepcion", label: "Recepción" },
  { id: "mecanico", label: "Mecánico" },
];
const chip =
  "inline-flex min-h-tap cursor-pointer items-center gap-1.5 rounded-pill border-2 border-border-field bg-surface-raised px-3 text-app-label font-bold hover:border-border-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken";

// The prototype's own strip, never part of the product: the way to the proposal, «Ver como» and the decisions of the screen under it.
export function ProtoBar({
  ids,
  roles = false,
  children,
}: {
  ids: number[];
  roles?: boolean;
  children?: React.ReactNode;
}) {
  const { role } = useDemo();
  const [shown, setShown] = useState<Decision | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <aside
      aria-label="Prototipo"
      className="border-b-2 border-dashed border-border-field bg-surface-sunken"
    >
      <div className="mx-auto grid max-w-[90rem] gap-2 px-4 py-2 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link
            href={BASE}
            className="inline-flex min-h-tap items-center gap-1.5 font-bold underline-offset-4 hover:underline"
          >
            <ArrowLeft aria-hidden="true" weight="bold" className="size-4.5" />
            Propuesta
          </Link>
          <span className="hidden items-center gap-1.5 text-app-label text-ink-muted sm:inline-flex">
            <Flask aria-hidden="true" weight="bold" className="size-4.5" />
            Prototipo: nada se guarda
          </span>
          {roles && (
            <label className="ml-auto flex items-center gap-2 text-app-label font-bold">
              Ver como
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="min-h-tap rounded-control border-2 border-border-field bg-surface-raised px-2 text-app-body font-bold hover:border-border-strong"
              >
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {children}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="shrink-0 text-app-label font-bold">Decisiones</span>
          {ids.map((id) => {
            const d = decision(id);
            return (
              <a
                key={id}
                href={`${BASE}#r${id}`}
                className={cn(chip, "shrink-0")}
                onClick={(e) => {
                  e.preventDefault();
                  setShown(d);
                  setOpen(true);
                }}
              >
                <span className="numeric">R{id}</span>
                <span className="font-semibold">{d.short}</span>
              </a>
            );
          })}
        </div>
      </div>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={shown ? `R${shown.id}. ${shown.title}` : "Decisión"}
        wide
      >
        {shown && <DecisionBody d={shown} onLeave={() => setOpen(false)} />}
      </Sheet>
    </aside>
  );
}

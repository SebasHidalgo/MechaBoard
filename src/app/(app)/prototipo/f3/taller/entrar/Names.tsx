"use client";

import Link from "next/link";
import { BackLink } from "@/components/ui/back-link";
import { BASE, people } from "../../data";
import { DeviceShell } from "../../DeviceShell";
import { useDemo } from "../../store";

export function Names() {
  const { orders } = useDemo();
  return (
    <DeviceShell ids={[20, 19, 17, 21]}>
      <div className="mx-auto grid max-w-3xl gap-6">
        <div>
          <BackLink href={`${BASE}/taller`}>La pizarra</BackLink>
          <h1 className="mt-1 font-display text-app-hero font-extrabold">
            ¿Quién es usted?
          </h1>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {people
            .filter((p) => p.role === "mecanico" || p.role === "dueno")
            .sort((a, b) => a.role.localeCompare(b.role) * -1)
            .map((p) => {
              const has = orders.filter(
                (o) =>
                  o.mechanic === p.id &&
                  o.state !== "listo" &&
                  o.state !== "entregado",
              ).length;
              return (
                <li key={p.id}>
                  <Link
                    href={`${BASE}/taller/entrar/${p.id}`}
                    className="flex min-h-24 items-center gap-4 rounded-panel border-2 border-border-strong bg-surface-raised px-4 transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-14 shrink-0 place-items-center rounded-pill bg-surface-inverse font-display text-app-title font-extrabold text-ink-inverse"
                    >
                      {p.name[0]}
                    </span>
                    <span className="grid min-w-0">
                      <span className="text-app-heading font-bold">
                        {p.name}
                      </span>
                      <span className="text-ink-muted">
                        {has ? `${has} por terminar` : "Nada por terminar"}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
        </ul>
        <p className="text-ink-muted">
          Aquí salen los mecánicos y quien tenga un PIN. En esta tableta todos
          entran como mecánicos, también la dueña.
        </p>
      </div>
    </DeviceShell>
  );
}

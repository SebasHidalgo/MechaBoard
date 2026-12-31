"use client";

import { Check } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { BASE, firstName, type Order, otNumber, people } from "../../../data";
import { Shell } from "../../../Shell";
import { assign, isOffice, useActing, useDemo } from "../../../store";

// Who has it (R16): each person with what they hold now, the mechanics first.
export function Assign({ n }: { n: number }) {
  const router = useRouter();
  const { orders } = useDemo();
  const me = useActing(false);
  const o = orders.find((x) => x.n === n)!;
  const [chosen, setChosen] = useState<string | null>(o.mechanic);
  const back = `${BASE}/ordenes/${n}`;
  const holds = (id: string) =>
    orders.filter(
      (x) =>
        x.mechanic === id && x.state !== "listo" && x.state !== "entregado",
    );
  const list = [...people].sort(
    (a, b) => Number(b.role === "mecanico") - Number(a.role === "mecanico"),
  );
  return (
    <Shell ids={[16, 12, 17]}>
      <div className="grid gap-6">
        <PageHeader
          back={{ href: back, label: otNumber(n) }}
          title="¿Quién la tiene a cargo?"
          lead={`${o.vehicle}. Reportó: ${o.reported}`}
          aside={<PlateBadge plate={o.plate} />}
        />
        {!isOffice(me.role) ? (
          <Notice tone="warning" title="Asignar es de la oficina">
            Un mecánico puede tomar una orden que no tenga a nadie, desde la
            página de la orden.
          </Notice>
        ) : (
          <form
            action="#"
            className="grid gap-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (chosen !== o.mechanic) {
                assign(me, n, chosen);
                toast.success(
                  chosen
                    ? `Ahora la tiene ${firstName(chosen)}.`
                    : "Quedó sin asignar.",
                );
              }
              router.push(back);
            }}
          >
            <fieldset>
              <legend className="sr-only">Persona a cargo</legend>
              <div className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                {list.map((p) => (
                  <Choice
                    key={p.id}
                    on={chosen === p.id}
                    onChoose={() => setChosen(p.id)}
                    name={p.name}
                    role={p.roleLabel}
                    holds={holds(p.id)}
                  />
                ))}
                {o.mechanic && (
                  <Choice
                    on={chosen === null}
                    onChoose={() => setChosen(null)}
                    name="Dejarla sin asignar"
                  />
                )}
              </div>
            </fieldset>
            <Button
              type="submit"
              size="lg"
              className="justify-self-stretch sm:justify-self-start"
              disabled={!chosen && !o.mechanic}
            >
              {chosen
                ? `Asignar a ${firstName(chosen)}`
                : o.mechanic
                  ? "Dejar sin asignar"
                  : "Escoja a alguien"}
            </Button>
          </form>
        )}
      </div>
    </Shell>
  );
}

function Choice({
  on,
  onChoose,
  name,
  role,
  holds,
}: {
  on: boolean;
  onChoose: () => void;
  name: string;
  role?: string;
  holds?: Order[];
}) {
  return (
    <label
      className={cn(
        "grid min-h-tap-lg cursor-pointer grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-x-3 px-4 py-3 transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-paper has-focus-visible:outline-3 has-focus-visible:-outline-offset-3 has-focus-visible:outline-focus sm:px-5",
        on && "bg-surface-sunken hover:bg-surface-sunken",
      )}
    >
      <input
        type="radio"
        name="persona"
        checked={on}
        onChange={onChoose}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          "grid size-8 place-items-center rounded-pill border-2",
          on
            ? "border-border-strong bg-surface-inverse text-ink-inverse"
            : "border-border-field bg-surface-raised",
        )}
      >
        {on && <Check weight="bold" className="size-4.5" />}
      </span>
      <span className="grid gap-0.5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:items-center sm:gap-4">
        <span className="grid">
          <span className="text-app-field font-bold">{name}</span>
          {role && (
            <span className="text-app-label text-ink-muted">{role}</span>
          )}
        </span>
        {holds && (
          <span className="text-app-label text-ink-muted">
            {holds.length === 0
              ? "Sin órdenes ahora"
              : `${holds.length} ${holds.length === 1 ? "orden" : "órdenes"}: ${holds.map((h) => h.vehicle.replace(/ \d{4}$/, "")).join(", ")}`}
          </span>
        )}
      </span>
    </label>
  );
}

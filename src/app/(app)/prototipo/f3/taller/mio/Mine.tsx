"use client";

import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useState } from "react";
import { OrderStateChip } from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Button } from "@/components/ui/button";
import { Region, RegionTitle } from "@/components/ui/region";
import { toast } from "@/components/ui/toast";
import { Board } from "../../Board";
import { Marks } from "../../Card";
import { BASE, firstName, type Order, upper, when } from "../../data";
import { DeviceShell } from "../../DeviceShell";
import { take, useActing, useDemo } from "../../store";

const href = (o: Order) => `${BASE}/taller/ordenes/${o.n}`;

// What a mechanic sees after the PIN: their orders, the ones nobody has, and the whole board a tap away (R12, R21).
export function Mine() {
  const { orders } = useDemo();
  const me = useActing(true);
  const [whole, setWhole] = useState(false);
  const live = orders.filter((o) => o.state !== "entregado");
  const due = (o: Order) => o.promised?.getTime() ?? Infinity;
  const mine = live
    .filter((o) => o.mechanic === me.id && o.state !== "listo")
    .sort((a, b) => (due(a) === due(b) ? a.n - b.n : due(a) - due(b)));
  const free = live.filter((o) => !o.mechanic);
  return (
    <DeviceShell ids={[21, 12, 20, 22]} inside>
      <div className="grid gap-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-app-hero font-extrabold">
            {whole ? "La pizarra" : `Lo suyo, ${firstName(me.id)}`}
          </h1>
          <Button variant="outline" size="lg" onClick={() => setWhole(!whole)}>
            {whole ? "Ver lo mío" : "Ver toda la pizarra"}
          </Button>
        </div>
        {whole ? (
          <Board orders={orders} me={me.id} mechanic={false} hrefOf={href} />
        ) : (
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
            <Region className="grid gap-3">
              <RegionTitle className="font-display text-app-title font-extrabold">
                A su cargo
              </RegionTitle>
              {mine.length ? (
                <ul className="grid gap-3">
                  {mine.map((o) => (
                    <li key={o.n}>
                      <Link
                        href={href(o)}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-panel border-2 border-border-strong bg-surface-raised p-4 transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken sm:p-5"
                      >
                        <span className="grid gap-3">
                          <span className="flex flex-wrap items-center gap-3">
                            <PlateBadge plate={o.plate} size="sm" />
                            <span className="text-app-heading font-bold">
                              {o.vehicle}
                            </span>
                          </span>
                          <span className="text-ink-muted">{o.reported}</span>
                          <span className="flex flex-wrap items-center gap-x-3 gap-y-3">
                            <OrderStateChip state={o.state} size="sm" />
                            <Marks o={o} size="sm" />
                            <span className="numeric text-app-label font-bold">
                              {o.promised
                                ? `Para ${when(o.promised)}`
                                : "Sin fecha todavía"}
                            </span>
                          </span>
                        </span>
                        <CaretRight
                          aria-hidden="true"
                          weight="bold"
                          className="size-6"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-panel border-2 border-dashed border-border-field bg-surface-paper px-5 py-6 text-ink-muted">
                  No tiene órdenes a cargo. Tome una de las que están sin
                  asignar.
                </p>
              )}
            </Region>
            <Region className="grid gap-3">
              <RegionTitle className="font-display text-app-title font-extrabold">
                Sin asignar
              </RegionTitle>
              {free.length ? (
                <ul className="divide-y-2 divide-border-subtle rounded-panel border-2 border-border-strong bg-surface-paper">
                  {free.map((o) => (
                    <li key={o.n} className="grid gap-3 p-4">
                      <span className="flex flex-wrap items-center gap-3">
                        <PlateBadge plate={o.plate} size="sm" />
                        <span className="font-bold">{o.vehicle}</span>
                      </span>
                      <span className="text-ink-muted">{o.reported}</span>
                      <span className="flex flex-wrap items-center gap-3">
                        <Button
                          variant="ink"
                          aria-label={`Tomar la orden del ${o.vehicle}`}
                          onClick={() => {
                            take(me, o.n);
                            toast.success("Es suya.");
                          }}
                        >
                          Tomar esta orden
                        </Button>
                        <span className="numeric text-app-label text-ink-muted">
                          {upper(when(o.path.recibido!))}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-ink-muted">Todas tienen a alguien.</p>
              )}
            </Region>
          </div>
        )}
      </div>
    </DeviceShell>
  );
}

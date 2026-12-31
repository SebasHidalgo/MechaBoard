"use client";

import { WhatsappLogo } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";
import { ORDER_STATE_META } from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { toast } from "@/components/ui/toast";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { isLate, SHOP, since, upper, when } from "../data";
import { ProtoBar } from "../ProtoBar";
import { useDemo } from "../store";

// The customer's words for each state (R23), never the shop's.
const SAYS: Record<OrderState, { title: string; line: string; step: string }> =
  {
    recibido: {
      title: "Ya lo recibimos",
      line: "Pronto lo revisamos.",
      step: "Recibido",
    },
    diagnostico: {
      title: "Lo estamos revisando",
      line: "Al terminar le informamos la fecha estimada.",
      step: "En revisión",
    },
    aprobacion: {
      title: "Esperamos su respuesta",
      line: "Ya sabemos qué tiene. El taller le escribe o le llama para explicarle.",
      step: "Su respuesta",
    },
    reparacion: {
      title: "Lo estamos reparando",
      line: "Hacemos lo que usted aprobó.",
      step: "En reparación",
    },
    listo: {
      title: "Ya está: puede venir por él",
      line: "Pase cuando guste, en el horario del taller.",
      step: "Listo",
    },
    entregado: {
      title: "Entregado",
      line: "Este comprobante se puede ver por 7 días más.",
      step: "Entregado",
    },
  };

export function CustomerLink() {
  const { orders } = useDemo();
  const [n, setN] = useState(142);
  const o = orders.find((x) => x.n === n)!;
  const says = SAYS[o.state];
  const here = ORDER_STATES.indexOf(o.state);
  return (
    <div className="min-h-svh bg-surface">
      <ProtoBar ids={[23, 24, 5, 6]}>
        <label className="flex min-w-0 flex-wrap items-center gap-2 text-app-label font-bold">
          Ver el enlace de
          <select
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
            className="min-h-tap w-full min-w-0 rounded-control border-2 border-border-field bg-surface-raised px-2 text-app-body font-bold hover:border-border-strong sm:w-auto"
          >
            {orders.map((x) => (
              <option key={x.n} value={x.n}>
                {x.vehicle}: {ORDER_STATE_META[x.state].label}
              </option>
            ))}
          </select>
        </label>
      </ProtoBar>
      <header className="surface-inverse">
        <div className="mx-auto max-w-2xl px-4 py-4 sm:px-8">
          <p className="font-display text-app-title font-extrabold">{SHOP}</p>
        </div>
      </header>
      <main className="mx-auto grid max-w-2xl gap-7 px-4 pt-6 pb-14 sm:px-8 sm:pt-8">
        <section
          aria-labelledby="avance"
          className="grid gap-6 rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-7"
        >
          <div className="flex flex-wrap items-center gap-3">
            <PlateBadge plate={o.plate} size="sm" />
            <span className="font-bold">{o.vehicle}</span>
          </div>
          <div className="grid gap-1.5">
            <h1
              id="avance"
              className="font-display text-app-hero font-extrabold text-balance"
            >
              {says.title}
            </h1>
            <p className="text-app-field">
              {o.unrepaired
                ? "No se hizo ninguna reparación, como usted lo decidió."
                : says.line}
            </p>
            <p className="text-ink-muted">Desde {when(since(o))}</p>
          </div>
          {o.pause?.reason === "repuesto" && (
            <Notice tone="warning" title="Esperamos un repuesto">
              Desde {when(o.pause.since)}
            </Notice>
          )}
          <ol className="grid grid-cols-6 gap-1.5" aria-label="Avance">
            {ORDER_STATES.map((s, i) => (
              <li
                key={s}
                aria-current={i === here ? "step" : undefined}
                className="grid content-start gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-3 rounded-pill border-2",
                    i === here
                      ? "border-border-strong bg-accent"
                      : i < here
                        ? "border-border-strong bg-surface-inverse"
                        : "border-border-field bg-surface-paper",
                  )}
                />
                <span
                  className={cn(
                    "text-app-meta",
                    i === here ? "font-bold" : "text-ink-muted",
                    "max-sm:sr-only",
                  )}
                >
                  {SAYS[s].step}
                </span>
              </li>
            ))}
          </ol>
          {o.state !== "listo" && o.state !== "entregado" && (
            <div className="grid gap-0.5 border-t-2 border-border-subtle pt-4">
              <p className="text-ink-muted">Fecha estimada</p>
              <p className="text-app-heading font-bold">
                {o.promised
                  ? upper(when(o.promised))
                  : "Se la informamos después del diagnóstico"}
              </p>
              {isLate(o) && (
                <p className="text-ink-muted">
                  Esa hora ya pasó. El taller le informará la nueva.
                </p>
              )}
            </div>
          )}
          <Button
            variant="outline"
            size="lg"
            onClick={() => toast.info("Aquí se abre WhatsApp con el taller.")}
          >
            <WhatsappLogo aria-hidden="true" weight="bold" />
            Escribir al taller
          </Button>
        </section>
        <p className="text-ink-muted">
          Debajo sigue el comprobante de la recepción, igual que hoy: lo que
          reportó, los daños, las fotos y el texto que aceptó. Todo detrás del
          mismo código por correo.
        </p>
      </main>
    </div>
  );
}

"use client";

import { CameraIcon } from "lucide-react";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { board, order, shop, stages } from "@/lib/sample";
import { cn } from "@/lib/utils";
import { useScrub } from "./useScrub";

// Each car moves one column at its own scroll window.
const MOVES: Record<string, { from: number; to: number; a: number }> = {
  "ÑRV-219": { from: 1, to: 2, a: 0.34 },
  "BÑT-482": { from: 3, to: 4, a: 0.44 },
  "MÑK-901": { from: 3, to: 4, a: 0.56 },
  "BHÑ-337": { from: 4, to: 5, a: 0.66 },
};

export function Product() {
  const ref = useScrub<HTMLElement>(
    (el, p) => el.style.setProperty("--s", p.toFixed(4)),
    { start: "top 85%", end: "bottom 40%" },
  );
  // The late order rises to the top as it turns late.
  const late = [...board].sort((a, b) => Number(!!b.late) - Number(!!a.late));

  return (
    <section
      ref={ref}
      id="producto"
      className="product"
      aria-labelledby="product-title"
    >
      <div className="wrap">
        <h2 id="product-title" className="h2">
          Una pizarra para el taller.
          <br />
          Un enlace para el cliente.
        </h2>
        <p className="sub">
          Así va a funcionar. La persona dueña del taller ve todos los carros de
          un vistazo y mueve cada orden con el dedo. Cada movimiento deja listo
          el aviso para el cliente por WhatsApp. Si una orden se atrasa, sube y
          se pone roja.
        </p>
      </div>

      <div className="devices">
        <figure className="laptop" aria-label={`Pizarra de ${shop.name}`}>
          <div className="laptop-screen">
            <div className="app-bar">
              <b>Pizarra</b>
              <span>{shop.name} · hoy</span>
            </div>
            <div className="kanban">
              {stages.map((s) => (
                <p key={s} className="kanban-head">
                  {s}
                </p>
              ))}
              <div className="kanban-body">
                {board.map((r, i) => {
                  const m = MOVES[r.plate];
                  return (
                    <div
                      key={r.plate}
                      className="kcard"
                      data-late={r.late ? "" : undefined}
                      data-us={r.plate === order.plate ? "" : undefined}
                      style={
                        {
                          "--r0": i,
                          "--r1": late.indexOf(r),
                          "--from": m.from,
                          "--to": m.to,
                          "--a": m.a,
                        } as React.CSSProperties
                      }
                    >
                      <PlateBadge
                        plate={r.plate}
                        size="sm"
                        className="max-w-full self-start text-[1.05rem] max-md:px-[0.2em] max-md:text-[0.6875rem]"
                      />
                      {r.late && <span className="kflag">Atrasado</span>}
                      <span className="kveh">{r.vehicle}</span>
                      <span className="kdet">
                        {r.late && <span className="klate">Atrasado · </span>}
                        {r.customer}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="laptop-base" />
        </figure>

        <figure
          className="dphone"
          aria-label="Ingreso de un carro en el teléfono del taller"
        >
          <div className="dphone-screen">
            <div className="app-bar">
              <b>Ingreso</b>
              <PlateBadge plate={order.plate} size="sm" />
            </div>
            <div className="p-3">
              <p className="text-[0.8125rem] font-semibold text-ink-muted">
                Fotos de ingreso
              </p>
              <ol className="slots">
                {Array.from({ length: order.photos }, (_, i) => (
                  <li key={i} style={{ "--i": i } as React.CSSProperties}>
                    <CameraIcon
                      aria-hidden="true"
                      className="size-6"
                      strokeWidth={2.25}
                    />
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-[0.8125rem] font-semibold text-ink-muted">
                Kilometraje
              </p>
              <p
                className={cn(
                  fieldClass,
                  "mt-1 flex min-h-12 items-center numeric font-bold",
                )}
              >
                {order.km}
              </p>
              <p className="mt-3 text-[0.8125rem] font-semibold text-ink-muted">
                Firma de {order.customer}
              </p>
              <div className="sign sign-app">
                <svg viewBox="0 0 220 48" aria-hidden="true">
                  <path d="M6 34c14-22 22-26 24-14s-6 20 2 14 14-22 20-18-4 20 4 18 12-16 18-12 2 12 10 10 16-14 24-10 6 8 14 6 20-10 30-8 22 4 34 0 30-6 38-8" />
                </svg>
              </div>
            </div>
            {/* A picture of the app's main action, not a control on this page. */}
            <Button
              asChild
              variant="primary"
              className="pointer-events-none absolute inset-x-3 bottom-4"
            >
              <span>Guardar y avisar a {order.customerFirst}</span>
            </Button>
          </div>
        </figure>
      </div>
      <p className="wrap mt-3 text-[0.9375rem] font-semibold text-ink-muted">
        Datos de ejemplo: el taller, el cliente y las placas son inventados.
      </p>

      <div className="wrap">
        <dl className="facts">
          <div>
            <dt>Atrasos</dt>
            <dd>
              Lo atrasado sube y se pone rojo: usted se entera antes que el
              cliente.
            </dd>
          </div>
          <div>
            <dt>Historia</dt>
            <dd>
              Cada orden guarda sus fotos de ingreso, la firma, las aprobaciones
              y el pago.
            </dd>
          </div>
          <div>
            <dt>Una mano</dt>
            <dd>Botones grandes, pensados para usarla en el teléfono.</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

"use client";

import { CameraIcon } from "lucide-react";
import { board, order, shop, stages } from "@/lib/sample";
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
      className="lc-product"
      aria-labelledby="lc-product-title"
    >
      <div className="lc-wrap">
        <h2 id="lc-product-title" className="lc-h2">
          Una pizarra para el taller.
          <br />
          Un enlace para el cliente.
        </h2>
        <p className="lc-sub">
          Así va a funcionar: lo estamos construyendo con talleres piloto. El
          dueño ve todos los carros de un vistazo y mueve cada orden con el
          dedo. Cada movimiento deja listo el aviso para el cliente por
          WhatsApp. Si una orden se atrasa, sube y se pone roja.
        </p>
      </div>

      <div className="lc-devices">
        <figure className="lc-laptop" aria-label={`Pizarra de ${shop.name}`}>
          <div className="lc-laptop-screen">
            <div className="lc-app-bar">
              <b>Pizarra</b>
              <span>{shop.name} · hoy</span>
            </div>
            <div className="lc-kanban">
              {stages.map((s) => (
                <p key={s} className="lc-kanban-head">
                  {s}
                </p>
              ))}
              <div className="lc-kanban-body">
                {board.map((r, i) => {
                  const m = MOVES[r.plate];
                  return (
                    <div
                      key={r.plate}
                      className="lc-kcard"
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
                      <span className="lc-kplate">{r.plate}</span>
                      <span className="lc-kveh">{r.vehicle}</span>
                      <span className="lc-kdet">
                        {r.late && (
                          <span className="lc-klate">Atrasado · </span>
                        )}
                        {r.customer}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="lc-laptop-base" />
        </figure>

        <figure
          className="lc-dphone"
          aria-label="Ingreso de un carro en el teléfono del taller"
        >
          <div className="lc-dphone-screen">
            <div className="lc-app-bar">
              <b>Ingreso</b>
              <span>{order.plate}</span>
            </div>
            <div className="p-3">
              <p className="text-[0.8125rem] font-semibold text-ink-muted">
                Fotos de ingreso
              </p>
              <ol className="lc-slots">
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
              <p className="lc-field tabular-nums">{order.km}</p>
              <p className="mt-3 text-[0.8125rem] font-semibold text-ink-muted">
                Firma de {order.customer}
              </p>
              <div className="lc-sign lc-sign-app">
                <svg viewBox="0 0 220 48" aria-hidden="true">
                  <path d="M6 34c14-22 22-26 24-14s-6 20 2 14 14-22 20-18-4 20 4 18 12-16 18-12 2 12 10 10 16-14 24-10 6 8 14 6 20-10 30-8 22 4 34 0 30-6 38-8" />
                </svg>
              </div>
            </div>
            <span className="lc-dphone-cta">
              Guardar y avisar a {order.customerFirst}
            </span>
          </div>
        </figure>
      </div>
      <p className="lc-wrap mt-3 text-[0.9375rem] font-semibold text-ink-muted">
        Datos de ejemplo: el taller, el cliente y las placas son inventados.
      </p>

      <ul className="lc-wrap lc-facts">
        <li>
          <b>Lo atrasado sube y se pone rojo.</b> Usted se entera antes que el
          cliente.
        </li>
        <li>
          <b>Cada orden, con su historia.</b> Fotos de ingreso, firma,
          aprobaciones y pago en un solo lugar.
        </li>
        <li>
          <b>Pensada para el teléfono.</b> Botones grandes, para usarla con una
          mano.
        </li>
      </ul>
    </section>
  );
}

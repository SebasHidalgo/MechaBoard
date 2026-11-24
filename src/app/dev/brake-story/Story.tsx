"use client";

import { BrakeStory, CHAPTERS } from "@/features/brake-story";
import {
  colones,
  order,
  payment,
  quote,
  reminders,
  totals,
} from "@/lib/sample";

const t = totals(quote);
const card = "rounded-lg bg-white p-5 shadow-sm ring-1 ring-neutral-200";
const step = (a: number, b: number) =>
  ({ opacity: `clamp(0, (var(--card-t) - ${a}) * ${b}, 1)` }) as const;

const cards = [
  <div key="llega" className={card}>
    <p className="text-sm text-neutral-600">1 · Llega el carro · 07:42</p>
    <h2 className="mt-1 text-2xl font-semibold">{order.plate}</h2>
    <p>
      {order.vehicle} · {order.km}
    </p>
    <p className="mt-2 text-neutral-700">
      {order.photos} fotos de ingreso y firma de {order.customer}
    </p>
  </div>,
  <div key="diagnostico" className={card}>
    <p className="text-sm text-neutral-600">2 · Diagnóstico · 08:05</p>
    <div className="mt-2 flex gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brake-story/finding-pads.webp"
        alt="Pastilla de freno gastada, casi sin material"
        width={120}
        height={90}
        className="h-[90px] w-[120px] rounded object-cover"
      />
      <div>
        <h2 className="text-2xl font-semibold">Pastillas al 10 %</h2>
        <p className="text-neutral-700">Discos rayados. Chilla al frenar.</p>
      </div>
    </div>
  </div>,
  <div key="cotizacion" className={card}>
    <p className="text-sm text-neutral-600">3 · Cotización · 08:20</p>
    <ul className="mt-2 space-y-1">
      {quote.map((q, i) => (
        <li key={q.id} className="flex justify-between gap-4">
          <span className={q.checked ? "" : "text-neutral-600 line-through"}>
            {q.label}
          </span>
          <span
            className="tabular-nums"
            data-count={q.checked ? q.price : undefined}
            data-count-at={`${0.35 + i * 0.02},${0.39 + i * 0.02}`}
          >
            {colones(q.price)}
          </span>
        </li>
      ))}
    </ul>
    <p className="mt-3 flex justify-between border-t border-neutral-200 pt-2">
      <span>IVA 13 %</span>
      <span
        className="tabular-nums"
        data-count={t.iva}
        data-count-at="0.42,0.46"
      >
        {colones(t.iva)}
      </span>
    </p>
    <p className="flex justify-between text-xl font-semibold">
      <span>Total</span>
      <span
        className="tabular-nums"
        data-count={t.total}
        data-count-at="0.43,0.48"
      >
        {colones(t.total)}
      </span>
    </p>
    <p className="mt-2 text-neutral-700" style={step(0.75, 8)}>
      {order.customerFirst} aprobó {t.count} de {quote.length} por WhatsApp
    </p>
  </div>,
  <div key="reparacion" className={card}>
    <p className="text-sm text-neutral-600">4 · Reparación</p>
    <h2 className="mt-1 text-2xl font-semibold">{order.id}</h2>
    <p className="relative h-7">
      <span
        className="absolute"
        style={{ opacity: "clamp(0, (0.7 - var(--card-t)) * 8, 1)" }}
      >
        En reparación
      </span>
      <span className="absolute font-semibold" style={step(0.7, 8)}>
        Listo
      </span>
    </p>
  </div>,
  <div key="entrega" className={card}>
    <p className="text-sm text-neutral-600">5 · Entrega · {payment.at}</p>
    <h2 className="mt-1 text-2xl font-semibold">{colones(payment.amount)}</h2>
    <p>
      {payment.method} · Ref. {payment.reference} · recibido por el taller
    </p>
    <p className="mt-2 text-neutral-700">
      WhatsApp a {order.customerFirst}: su {order.vehicle} está listo.
    </p>
  </div>,
  <div key="vuelve" className={card}>
    <p className="text-sm text-neutral-600">6 · Vuelve</p>
    <p>
      Próximo servicio: {reminders.nextServiceKm.toLocaleString("es-CR")} km o{" "}
      {reminders.nextServiceMonth}
    </p>
    <p>
      Revisión técnica en {reminders.inspectionMonth} (placa terminada en{" "}
      {reminders.plateDigit})
    </p>
    <a
      href="#"
      className="mt-3 inline-flex min-h-11 items-center rounded bg-neutral-900 px-4 text-white"
    >
      Quiero ser taller piloto
    </a>
  </div>,
];

export function Story() {
  return (
    <BrakeStory
      label="Una orden de taller, de principio a fin"
      cards={cards}
      stills={CHAPTERS.map((c) => ({
        src: `/brake-story/still-${c.id}.webp`,
        alt: `Freno de disco: ${c.title}`,
      }))}
      stillsClassName="mx-auto grid max-w-3xl gap-10 p-6"
      labels={
        <>
          <span
            data-anchor="rotor"
            data-offset="0.12,-0.08,0.02"
            className="absolute top-0 left-0 size-2 [transform:translate(var(--ax),var(--ay))] rounded-full bg-orange-600"
          />
        </>
      }
    />
  );
}

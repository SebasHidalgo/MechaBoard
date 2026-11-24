"use client";

import { useState } from "react";
import { colones, IVA, order, payment, quote, totals } from "@/lib/sample";
import { brand } from "@/lib/brand";
import { Plate } from "./Plate";

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "setiembre",
  "octubre",
];
// Light vehicles: 1 → enero … 9 → setiembre, 0 → octubre.
const monthFor = (d: number) => MONTHS[d === 0 ? 9 : d - 1];
const t = totals(quote);
const full = totals(quote.map((q) => ({ ...q, checked: true })));

export function CostaRica() {
  const [digit, setDigit] = useState(Number(order.plate.slice(-1)));
  const plate = `${order.plate.slice(0, -1)}${digit}`;

  return (
    <section id="costa-rica" className="lc-cr" aria-labelledby="lc-cr-title">
      <div className="lc-wrap">
        <h2 id="lc-cr-title" className="lc-h2">
          Colones, SINPE, IVA y revisión técnica.
          <br />
          Pensado desde aquí.
        </h2>
        <p className="lc-sub mt-3">Así va a funcionar en su taller.</p>
      </div>

      <ol className="lc-wrap lc-bays">
        <li className="lc-bay-row">
          <p className="lc-bay-n">01</p>
          <div>
            <h3 className="lc-h3">SINPE Móvil con referencia</h3>
            <p className="lc-sub mt-2">
              El pago queda en la orden con su número de referencia. Usted lo
              confirma al verlo en su cuenta y, con un toque, le manda la
              confirmación al cliente por WhatsApp.
            </p>
          </div>
          <div className="lc-bay-demo">
            <p
              className="lc-ref tabular-nums"
              aria-label={`Referencia ${payment.reference}`}
            >
              {payment.reference.match(/.{1,4}/g)?.map((g, i) => (
                <span key={i}>{g}</span>
              ))}
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 font-semibold">
              <span className="tabular-nums">{colones(payment.amount)}</span>
              <span className="lc-stamp">Recibido por el taller</span>
            </p>
          </div>
        </li>

        <li className="lc-bay-row">
          <p className="lc-bay-n">02</p>
          <div>
            <h3 className="lc-h3">IVA 13 % en cada línea</h3>
            <p className="lc-sub mt-2">
              Cada trabajo lleva su impuesto. El cliente aprueba unos y deja
              otros, y el total se ajusta solo.
            </p>
          </div>
          <table className="lc-bay-demo lc-iva">
            <thead>
              <tr>
                <th scope="col">Trabajo</th>
                <th scope="col">Precio</th>
                <th scope="col">IVA</th>
              </tr>
            </thead>
            <tbody>
              {quote.map((q) => (
                <tr key={q.id} data-off={q.checked ? undefined : ""}>
                  <td>
                    {q.label}
                    {!q.checked && <span className="lc-later">Después</span>}
                  </td>
                  <td className="tabular-nums">{colones(q.price)}</td>
                  <td className="tabular-nums">
                    {colones(Math.round(q.price * IVA))}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="lc-was">
                <th scope="row">Cotizado ({quote.length} trabajos)</th>
                <td colSpan={2} className="tabular-nums">
                  <s>{colones(full.total)}</s>
                </td>
              </tr>
              <tr>
                <th scope="row">
                  Aprobado ({t.count} de {quote.length}), con IVA
                </th>
                <td colSpan={2} className="tabular-nums">
                  {colones(t.total)}
                </td>
              </tr>
            </tfoot>
          </table>
        </li>

        <li className="lc-bay-row">
          <p className="lc-bay-n">03</p>
          <div>
            <h3 className="lc-h3">Revisión técnica por placa</h3>
            <p className="lc-sub mt-2">
              El último dígito de la placa dice el mes. {brand.name} le recuerda
              a usted antes; con un toque le escribe al cliente por WhatsApp, y
              el carro vuelve a su taller.
            </p>
          </div>
          <div className="lc-bay-demo">
            <div className="flex flex-wrap items-center gap-4">
              <Plate size="lg" digit>
                {plate}
              </Plate>
              <p className="lc-month" aria-live="polite">
                <small>Revisión en</small>
                {monthFor(digit)}
              </p>
            </div>
            <fieldset className="mt-4">
              <legend className="text-[0.9375rem] font-semibold">
                Pruebe con el último dígito de su placa
              </legend>
              <div className="lc-digits">
                {Array.from({ length: 10 }, (_, d) => (d + 1) % 10).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={d === digit}
                    onClick={() => setDigit(d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </li>
      </ol>
    </section>
  );
}

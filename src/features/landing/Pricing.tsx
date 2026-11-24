import { colones, plans } from "@/lib/sample";

// Provisional: plans differ only by shop size.
const SIZE: Record<string, { label: string; bays: number }> = {
  arranque: { label: "1 a 2 mecánicos", bays: 2 },
  taller: { label: "Hasta 5 mecánicos", bays: 5 },
  plus: { label: "Hasta 10 mecánicos", bays: 10 },
};

const INCLUDED = [
  "Ingreso con fotos, marcas de daños y firma",
  "Pizarra de órdenes en vivo",
  "Cotización con IVA 13 % por línea",
  "Aprobación ítem por ítem desde WhatsApp",
  "Pagos con referencia de SINPE Móvil",
  "Avisos al cliente en cada paso",
  "Recordatorios de servicio y de revisión técnica",
];

export function Pricing() {
  return (
    <section
      id="precios"
      className="lc-pricing"
      aria-labelledby="lc-price-title"
    >
      <div className="lc-wrap">
        <h2 id="lc-price-title" className="lc-h2">
          Todo incluido.
          <br />
          Pague según su taller.
        </h2>
      </div>
      <ol className="lc-wrap lc-plans">
        {plans.map((p) => {
          const s = SIZE[p.id];
          return (
            <li key={p.id} className="lc-plan">
              <h3 className="lc-plan-name">{p.name}</h3>
              <p className="lc-plan-size">{s.label}</p>
              <div className="lc-stalls" aria-hidden="true">
                {Array.from({ length: 10 }, (_, i) => (
                  <span key={i} data-on={i < s.bays ? "" : undefined} />
                ))}
              </div>
              <p className="lc-plan-price">
                <span className="tabular-nums">{colones(p.price)}</span>
                <small>por mes</small>
              </p>
              <a href="#demo" className="lc-btn w-full justify-center">
                Pedir una demo
              </a>
            </li>
          );
        })}
      </ol>
      <div className="lc-wrap lc-included">
        <h3 className="lc-h3">Incluido en los tres planes</h3>
        <ul>
          {INCLUDED.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="mt-6 text-(--ink2)">
          Próximamente: factura electrónica y citas en línea.
        </p>
      </div>
    </section>
  );
}

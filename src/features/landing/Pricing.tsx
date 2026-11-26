import { Button } from "@/components/ui/button";
import { colones, plans } from "@/lib/sample";

// Provisional: plans differ only by shop size.
const SIZE: Record<string, { label: string; bays: number }> = {
  arranque: { label: "1 a 2 mecánicos", bays: 2 },
  taller: { label: "3 a 5 mecánicos", bays: 5 },
  plus: { label: "6 a 10 mecánicos", bays: 10 },
};

const INCLUDED = [
  "Ingreso con fotos, marcas de daños y firma",
  "Pizarra de órdenes en vivo",
  "Cotización con IVA 13 % por línea",
  "Aprobación ítem por ítem desde un enlace por WhatsApp",
  "Pagos con referencia de SINPE Móvil, confirmados por el taller",
  "Avisos al cliente por WhatsApp, con un toque",
  "Recordatorios de servicio y de revisión técnica",
];

export function Pricing() {
  return (
    <section id="precios" className="pricing" aria-labelledby="price-title">
      <div className="wrap">
        <h2 id="price-title" className="h2">
          Pague según su taller.
        </h2>
        <p className="sub mt-3">
          Precios estimados de lanzamiento, se confirman con los talleres
          piloto. Por mes y con IVA incluido.
        </p>
      </div>
      <ol className="wrap plans">
        {plans.map((p) => {
          const s = SIZE[p.id];
          return (
            <li key={p.id} className="plan">
              <h3 className="plan-name">{p.name}</h3>
              <p className="plan-size">{s.label}</p>
              <div className="stalls" aria-hidden="true">
                {Array.from({ length: 10 }, (_, i) => (
                  <span key={i} data-on={i < s.bays ? "" : undefined} />
                ))}
              </div>
              <p className="plan-price">
                <span className="tabular-nums">{colones(p.price)}</span>
                <small>por mes, IVA incluido</small>
              </p>
            </li>
          );
        })}
      </ol>
      <div className="wrap mt-8 flex flex-col items-start gap-3 md:flex-row md:items-center md:gap-6">
        <Button asChild variant="ink" size="lg">
          <a href="#demo">Quiero ser taller piloto</a>
        </Button>
        <div className="max-w-136 text-[1.0625rem]">
          <p className="text-ink-muted">
            Ser taller piloto no lo compromete a un plan: las condiciones del
            piloto se conversan con cada taller.
          </p>
          {/* Its own line, so the whole 44 px row is the target. */}
          <a
            href="#demo"
            className="inline-flex min-h-tap items-center font-bold text-ink underline underline-offset-3"
          >
            ¿Más de 10 mecánicos? Hablemos
          </a>
        </div>
      </div>
      <div className="wrap included">
        <h3 className="h3">Incluido en los tres planes al lanzar</h3>
        <ul>
          {INCLUDED.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="mt-6 text-ink-muted">
          Después del lanzamiento, en una fase siguiente: factura electrónica,
          citas en línea y envío automático de avisos por WhatsApp.
        </p>
      </div>
    </section>
  );
}

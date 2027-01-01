import { Check, Hourglass } from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { colones, plans } from "@/lib/sample";
import { CTA } from "./copy";
import { cn } from "@/lib/utils";

// Provisional: plans differ only by shop size.
const SIZE: Record<string, string> = {
  arranque: "1 a 2 mecánicos",
  taller: "3 a 5 mecánicos",
  plus: "6 a 10 mecánicos",
};

const INCLUDED = [
  "Ingreso con fotos, marcas de daños y aceptación del cliente",
  "Pizarra de órdenes en vivo",
  "Cotización con IVA 13 % por línea",
  "Aprobación ítem por ítem desde un enlace por WhatsApp",
  "Pagos con referencia de SINPE Móvil, confirmados por el taller",
  "Avisos al cliente por WhatsApp, con un toque",
];

const LATER =
  "Después del lanzamiento, en una fase siguiente: recordatorios de servicio y de revisión técnica, factura electrónica, citas en línea y envío automático de avisos por WhatsApp.";

export function Pricing() {
  return (
    <section id="precios" className="sec price" aria-labelledby="price-title">
      <div className="wrap">
        <h2 id="price-title" className="h2" data-reveal>
          Pague según su taller.
        </h2>
        <p className="lead" data-reveal>
          Precios estimados de lanzamiento, se confirman con los talleres
          piloto. Por mes y con IVA incluido.
        </p>
        <ol className="tags">
          {plans.map((p, i) => (
            <li
              key={p.id}
              className={cn("tag", i === 1 && "tag--verm")}
              data-reveal
            >
              <span className="tag-hole" aria-hidden="true" />
              <h3 className="tag-name">{p.name}</h3>
              <p className="tag-size">{SIZE[p.id]}</p>
              <p className="tag-price numeric">{colones(p.price)}</p>
              <p className="tag-per">por mes, IVA incluido</p>
            </li>
          ))}
        </ol>
        <div className="price-act" data-reveal>
          <Button asChild variant="ink" size="lg">
            <a href="#demo">{CTA}</a>
          </Button>
          <div>
            <p className="text-ink-muted">
              Ser taller piloto no lo compromete a un plan: las condiciones del
              piloto se conversan con cada taller.
            </p>
            {/* Its own line, so the whole 44 px row is the target. */}
            <a href="#demo" className="link">
              ¿Más de 10 mecánicos? Hablemos
            </a>
          </div>
        </div>
        <div className="incl" data-reveal>
          <h3 className="h3">Incluido en los tres planes al lanzar</h3>
          <ul className="incl-list">
            {INCLUDED.map((x) => (
              <li key={x}>
                <Check weight="bold" aria-hidden="true" />
                {x}
              </li>
            ))}
          </ul>
          <p className="incl-later">
            <Hourglass weight="bold" aria-hidden="true" />
            {LATER}
          </p>
        </div>
      </div>
    </section>
  );
}

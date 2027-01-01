import { Camera, Checks, Clock } from "@phosphor-icons/react/dist/ssr";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Badge } from "@/components/ui/badge";
import { board, order, shop, stages } from "@/lib/sample";

const FACTS = [
  {
    title: "Atrasos",
    text: "Lo atrasado sube y se marca: usted se entera antes que el cliente.",
  },
  {
    title: "Historia",
    text: "Cada orden guarda sus fotos de ingreso, la aceptación del cliente, las aprobaciones y el pago.",
  },
  {
    title: "Una mano",
    text: "Botones grandes, pensados para usarla en el teléfono.",
  },
];

export function ShopSees() {
  return (
    <section id="producto" className="sec sees" aria-labelledby="product-title">
      <div className="wrap">
        <div className="sees-head" data-reveal>
          <h2 id="product-title" className="h2">
            <span>Una pizarra para el taller.</span>{" "}
            <span>Un enlace para el cliente.</span>
          </h2>
          <p className="lead">
            Así va a funcionar. La persona dueña del taller ve todos los carros
            de un vistazo y mueve cada orden con el dedo. Cada movimiento deja
            listo el aviso para el cliente por WhatsApp.
          </p>
        </div>

        <div className="sees-grid">
          <figure className="sees-board" data-reveal>
            <div className="mini" aria-hidden="true">
              {stages.map((s) => {
                const list = board.filter((c) => c.status === s);
                return (
                  <div key={s} className="mini-col">
                    <p className="mini-stage">
                      {s} <span className="numeric">{list.length}</span>
                    </p>
                    {list.map((c) => (
                      <div key={c.plate} className="mini-card">
                        <PlateBadge plate={c.plate} size="sm" />
                        <span className="mini-car">{c.vehicle}</span>
                        {c.late && (
                          <Badge tone="late" icon={Clock} size="sm">
                            Atrasado
                          </Badge>
                        )}
                        {s === "Listo" && (
                          <Badge tone="answer" icon={Checks} size="sm">
                            Ya está
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
            <figcaption className="cap">
              La pizarra de {shop.name} · datos de ejemplo: el taller, los
              clientes y las placas son inventados.
            </figcaption>
          </figure>

          <figure className="sees-phone" data-reveal>
            <div className="phone" aria-hidden="true">
              <p className="phone-title">Recibir carro</p>
              <PlateBadge plate={order.plate} />
              <dl className="phone-dl">
                <div>
                  <dt>Cliente</dt>
                  <dd>{order.customer}</dd>
                </div>
                <div>
                  <dt>Vehículo</dt>
                  <dd>{order.vehicle}</dd>
                </div>
                <div>
                  <dt>Kilometraje</dt>
                  <dd className="numeric">{order.km}</dd>
                </div>
              </dl>
              <div className="phone-photos">
                {Array.from({ length: order.photos }, (_, i) => (
                  <span key={i} className={i < 4 ? "is-on" : undefined}>
                    <Camera weight="bold" />
                  </span>
                ))}
              </div>
              <span className="phone-btn">Recibir carro</span>
            </div>
            <figcaption className="cap">El ingreso, en el teléfono</figcaption>
          </figure>
        </div>

        <dl className="facts">
          {FACTS.map((f) => (
            <div key={f.title} data-reveal>
              <dt className="h3">{f.title}</dt>
              <dd>{f.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

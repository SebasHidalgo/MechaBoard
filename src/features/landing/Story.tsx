import {
  Checks,
  Link as LinkIcon,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import { PlateBadge } from "@/components/domain/plate-badge";
import { colones, order, payment, quote, totals } from "@/lib/sample";
import { cn } from "@/lib/utils";

const t = totals(quote);

type Reply = { kind: "wa" | "link"; text: string; answer?: boolean };
type Moment = { title: string; text: string; reply?: Reply };

// One order's eight moments; every message is prepared by the app and sent by the shop with one tap.
const moments: Moment[] = [
  {
    title: "Recibido",
    text: "El carro entra con fotos, marcas de daños y la aceptación del cliente.",
    reply: {
      kind: "wa",
      text: `Recibimos su ${order.vehicle}, placa ${order.plate}.`,
    },
  },
  {
    title: "Diagnóstico",
    text: "El mecánico revisa y anota lo que encontró, desde el teléfono.",
  },
  {
    title: "Cotización",
    text: "Cada línea lleva su IVA 13 %. El cliente aprueba ítem por ítem desde un enlace por WhatsApp.",
    reply: {
      kind: "link",
      text: `Cotización ${order.id} · ${t.count} de ${quote.length} aprobados`,
    },
  },
  {
    title: "Reparación",
    text: "La orden avanza en la pizarra, en vivo, a la vista de todo el taller.",
  },
  {
    title: "Listo",
    text: "Un toque prepara el aviso. El taller lo envía desde su WhatsApp.",
    reply: { kind: "wa", text: "Ya está.", answer: true },
  },
  {
    title: "Pago por SINPE",
    text: "El cliente paga por SINPE Móvil y el taller confirma la referencia.",
    reply: {
      kind: "wa",
      text: `Recibimos ${colones(payment.amount)} · ref. ${payment.reference.slice(-5)}`,
    },
  },
  {
    title: "Entrega",
    text: "El carro sale pagado y la orden sale de la pizarra.",
  },
  {
    title: "Historia",
    text: "La orden guarda sus fotos de ingreso, la aceptación del cliente, las aprobaciones y el pago.",
  },
];

export function Story() {
  return (
    <section className="sec story" aria-labelledby="story-title">
      <div className="wrap">
        <div className="story-head" data-reveal>
          <h2 id="story-title" className="h2">
            Así camina una orden.
          </h2>
          <p className="lead">
            {order.customer} y su {order.vehicle},{" "}
            <PlateBadge
              plate={order.plate}
              size="sm"
              className="align-middle"
            />
            . Ocho momentos, y en cada uno el taller ya tiene la respuesta.
          </p>
        </div>
        <ol className="moments">
          {moments.map((m, i) => (
            <li key={m.title} className="moment" data-reveal>
              <span className="moment-n numeric" aria-hidden="true">
                {i + 1}
              </span>
              <div className="moment-body">
                <h3 className="h3">{m.title}</h3>
                <p>{m.text}</p>
              </div>
              {m.reply && (
                <div className="moment-reply">
                  <span className="moment-via">
                    {m.reply.kind === "wa" ? (
                      <>
                        <WhatsappLogo weight="bold" aria-hidden="true" />{" "}
                        Mensaje preparado
                      </>
                    ) : (
                      <>
                        <LinkIcon weight="bold" aria-hidden="true" /> Enlace
                        para el cliente
                      </>
                    )}
                  </span>
                  <span className={cn("say", m.reply.answer && "say--answer")}>
                    {m.reply.text}
                    {m.reply.answer && (
                      <Checks weight="bold" aria-hidden="true" />
                    )}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

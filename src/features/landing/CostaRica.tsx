import { PlateBadge } from "@/components/domain/plate-badge";
import { colones, IVA, order, payment, quote } from "@/lib/sample";

const pads = quote[0];

// One piece per item: what the shop actually sees for SINPE, IVA and the plate.
const ITEMS = [
  {
    title: "SINPE Móvil con referencia",
    text: "El pago queda en la orden con su número de referencia. Usted lo confirma al verlo en su cuenta y, con un toque, le manda la confirmación al cliente por WhatsApp.",
    art: (
      <span className="art">
        <span className="art-label">SINPE Móvil</span>
        <span className="art-code numeric">
          Ref. {payment.reference.match(/.{1,4}/g)?.join(" ")}
        </span>
        <span className="art-figure numeric">{colones(payment.amount)}</span>
      </span>
    ),
  },
  {
    title: "IVA 13 % en cada línea",
    text: "Cada trabajo lleva su impuesto. El cliente aprueba unos y deja otros, y el total se ajusta solo.",
    art: (
      <span className="art">
        <span className="art-label">{pads.label}</span>
        <span className="art-figure numeric">{colones(pads.price)}</span>
        <span className="art-figure numeric">
          + IVA {colones(pads.price * IVA)}
        </span>
      </span>
    ),
  },
  {
    title: "Revisión técnica por placa",
    text: "El último dígito de la placa dice el mes de la revisión. Los recordatorios llegan en una fase siguiente, después del lanzamiento.",
    art: (
      <span className="art">
        <span className="art-label">Placa</span>
        <PlateBadge plate={order.plate} digit />
        <span className="art-note">El último dígito marca el mes</span>
      </span>
    ),
  },
];

export function CostaRica() {
  return (
    <section id="costa-rica" className="sec cr" aria-labelledby="cr-title">
      <div className="wrap">
        <h2 id="cr-title" className="h2" data-reveal>
          <span>Colones, SINPE, IVA y revisión técnica.</span>{" "}
          <span>Pensado desde aquí.</span>
        </h2>
        <p className="lead" data-reveal>
          Así va a funcionar en su taller.
        </p>
        <ul className="cr-list">
          {ITEMS.map((item) => (
            <li key={item.title} className="cr-item" data-reveal>
              {item.art}
              <h3 className="h3">{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

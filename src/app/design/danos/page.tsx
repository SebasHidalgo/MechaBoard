import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader } from "@/components/ui/page-header";
import { devRoutesEnabled, openOnPreview } from "@/lib/dev-routes";
import { Style } from "./Style";

export const metadata: Metadata = {
  title: "Dibujo de daños",
  robots: { index: false, follow: false },
};

export const instant = false;

const STYLES = [
  {
    id: "a",
    name: "A. Desplegado",
    what: "El carro abierto, como hoy: el techo al centro, un lado a cada mano, el frente arriba y la parte de atrás abajo.",
    good: "Todo el carro a la vez: lo marcado se ve completo, sin cambiar de vista. Es el acomodo de hoy, así que nadie aprende nada nuevo.",
    cost: "Los lados salen acostados y el frente, de cabeza: hay que girar el carro en la mente. Es el más alto de los tres.",
  },
  {
    id: "b",
    name: "B. Por vistas",
    what: "Un lado del carro a la vez, en el orden de quien le da la vuelta. Deslice el dibujo o toque una pestaña.",
    good: "Cada lado se ve derecho y grande, como al caminar alrededor del carro. Es el más bajo: la lista queda a la vista.",
    cost: "Hay que cambiar de vista para marcar otro lado, y lo marcado en las demás queda en un número sobre su pestaña. De frente, la izquierda del carro queda a la derecha.",
  },
  {
    id: "c",
    name: "C. En ángulo",
    what: "Dos vistas desde una esquina: el frente con el lado izquierdo, y la parte de atrás con el derecho.",
    good: "Se reconoce como un carro de una vez. Las 21 partes están a la vista, derechas, sin cambiar de vista.",
    cost: "Lo del fondo sale pequeño: el espejo, el guardabarros y la llanta de más allá se tocan en un área mayor que su dibujo, que toma un poco de la parte vecina.",
  },
] as const;

const MODEL = [
  [
    "Peso",
    "La librería que lo dibuja pesa unas ocho veces más que el estilo C, y falta sumarle el modelo de cada tipo de vehículo.",
  ],
  [
    "Velocidad y batería",
    "En un celular barato tarda en aparecer, y girarlo pone a trabajar la parte gráfica del teléfono, que es lo que más calienta y gasta.",
  ],
  [
    "Teclado y sin scripts",
    "El teclado necesita los mismos 21 botones, y que el carro gire solo hasta cada parte. Sin scripts no se dibuja nada: queda la lista.",
  ],
  [
    "¿Le gana a los tres?",
    "No para esta tarea. Hay que girarlo para hallar cada parte, y lo marcado al otro lado se esconde. El estilo C da casi el mismo parecido sin girar nada.",
  ],
] as const;

export default async function Page() {
  await connection();
  if (!devRoutesEnabled() && !openOnPreview("/design/danos")) notFound();
  return (
    <main className="surface-app mx-auto grid min-h-svh max-w-6xl content-start gap-14 px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        title="Tres dibujos para marcar daños"
        lead="Toque una parte, elija el daño y véalo marcado. Las partes y sus nombres son los de hoy. Nada se guarda."
      />
      {STYLES.map(({ id, name, what, good, cost }) => (
        <section key={id} id={id} aria-labelledby={`${id}-t`}>
          <h2
            id={`${id}-t`}
            className="font-display text-app-title font-extrabold"
          >
            {name}
          </h2>
          <p className="mt-1 mb-5 max-w-[62ch] text-ink-muted">{what}</p>
          <Style which={id} />
          <dl className="mt-6 grid max-w-[62ch] gap-3">
            <div>
              <dt className="font-bold">Lo que hace bien</dt>
              <dd>{good}</dd>
            </div>
            <div>
              <dt className="font-bold">Lo que cuesta</dt>
              <dd>{cost}</dd>
            </div>
          </dl>
        </section>
      ))}
      <section aria-labelledby="modelo-t">
        <h2
          id="modelo-t"
          className="font-display text-app-title font-extrabold"
        >
          ¿Y un modelo 3D que se gira con el dedo?
        </h2>
        <p className="mt-1 mb-5 max-w-[62ch] text-ink-muted">
          No está construido. Esto es lo que costaría.
        </p>
        <dl className="grid max-w-[62ch] gap-3">
          {MODEL.map(([term, text]) => (
            <div key={term}>
              <dt className="font-bold">{term}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}

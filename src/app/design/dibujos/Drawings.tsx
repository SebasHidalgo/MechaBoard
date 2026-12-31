"use client";

import { useState } from "react";
import { VehicleDrawing } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { DRAWINGS, type Drawing, kindsOf, type Mark } from "@/lib/damage";
import { useHydrated } from "@/lib/use-hydrated";

const DRAWING_NAMES: [Drawing, string][] = [
  ["car", "Automóvil"],
  ["suv", "SUV o todoterreno"],
  ["van", "Panel o microbús"],
  ["pickup", "Pickup"],
  ["truck", "Camión"],
  ["tractor", "Cabezal"],
  ["bus", "Bus"],
  ["motorcycle", "Motocicleta"],
  ["quad", "Cuadraciclo"],
  ["other", "Equipo especial u otro"],
];
// Three marks a drawing: a panel from above, one of a side and a small part.
function sampleMarks(drawing: Drawing): Mark[] {
  const zones = DRAWINGS[drawing];
  return [1, Math.floor(zones.length / 2), zones.length - 1].map((i) => ({
    zone: zones[i],
    kinds: kindsOf(drawing, zones[i]).slice(0, 2),
  }));
}
// A drawing as step 5 has it, without its editor: a part opens at a tap, and closes at the next.
function SampleDrawing({ drawing }: { drawing: Drawing }) {
  const live = useHydrated();
  const [active, setActive] = useState<string | null>(null);
  return (
    <VehicleDrawing
      drawing={drawing}
      marks={sampleMarks(drawing)}
      pick={{
        live,
        held: false,
        active,
        onZone: (zone) => setActive(zone === active ? null : zone),
      }}
    />
  );
}

// The guide's drawings, apart from the rest of it: ten are seven times its size.
export function Drawings() {
  return (
    <main className="mx-auto w-full max-w-page px-gut pb-24">
      <header className="py-10">
        <p className="text-app-label font-bold tracking-widest text-ink-muted uppercase">
          Sistema de diseño
        </p>
        <h1 className="mt-2 display-tight text-display-2">
          Dibujos para marcar daños
        </h1>
        <p className="mt-4 max-w-2xl text-app-body text-ink-muted">
          Los diez, desde sus cuatro esquinas: dos vistas y «Ver el otro lado»
          en un teléfono, las cuatro desde 1024 px. Cada uno lleva tres marcas
          de ejemplo.
        </p>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-y-10">
        {DRAWING_NAMES.map(([drawing, name]) => (
          <figure key={drawing} className="max-w-3xl">
            <figcaption className="mb-3 text-app-heading font-bold">
              {name}
            </figcaption>
            <div data-drawing={drawing} className="max-sm:-mx-4">
              <SampleDrawing drawing={drawing} />
            </div>
          </figure>
        ))}
      </div>
    </main>
  );
}

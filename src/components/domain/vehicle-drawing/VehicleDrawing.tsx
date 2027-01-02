"use client";

import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useState, type ComponentType } from "react";
import { type Drawing, DRAWINGS, type Mark } from "@/lib/damage";
import { corners } from "./Corners";
import type { DrawingProps, Pick } from "./picking";

type Drawn = DrawingProps & { onMissing: () => void };

// A file that did not come says so once the page has its scripts, and throws nothing: an error met as a live fetch was answered left the whole page without them (F3-B).
const missing = () =>
  function MissingDrawing({ onMissing }: Drawn) {
    const tell = useEffectEvent(onMissing);
    useEffect(() => tell(), []);
    // What the server drew stays meanwhile: another thing here would be an error too.
    return (
      <div suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "" }} />
    );
  };

// A vehicle's drawing in step 5 (docs/f2.md, R8): each one is a file of its own, and only the one shown is loaded.
const DRAWN: Record<Drawing, ComponentType<Drawn>> = {
  car: dynamic(() => import("./views/car").then(corners, missing)),
  suv: dynamic(() => import("./views/suv").then(corners, missing)),
  van: dynamic(() => import("./views/van").then(corners, missing)),
  pickup: dynamic(() => import("./views/pickup").then(corners, missing)),
  truck: dynamic(() => import("./views/truck").then(corners, missing)),
  tractor: dynamic(() => import("./views/tractor").then(corners, missing)),
  bus: dynamic(() => import("./views/bus").then(corners, missing)),
  motorcycle: dynamic(() =>
    import("./views/motorcycle").then(corners, missing),
  ),
  quad: dynamic(() => import("./views/quad").then(corners, missing)),
  other: dynamic(() => import("./views/other").then(corners, missing)),
};

/** A vehicle's drawing with its marks, to choose parts on; `onFailed` when its file did not come: the step stands, and its list marks too. */
export function VehicleDrawing({
  drawing,
  marks,
  pick,
  onFailed,
}: {
  drawing: Drawing;
  marks: readonly Mark[];
  pick: Pick;
  onFailed?: () => void;
}) {
  const [failed, setFailed] = useState<Drawing | null>(null);
  // Another drawing: back at the first, it says so again.
  if (failed && failed !== drawing) setFailed(null);
  const Drawn = DRAWN[drawing];
  if (failed === drawing)
    return (
      <p className="rounded-control border-2 border-dashed border-border-field px-4 py-5 text-ink-muted">
        No se pudo cargar el dibujo. Marque los daños en la lista.
      </p>
    );
  return (
    <Drawn
      key={drawing}
      zones={DRAWINGS[drawing]}
      marks={marks}
      pick={pick}
      onMissing={() => {
        setFailed(drawing);
        onFailed?.();
      }}
    />
  );
}

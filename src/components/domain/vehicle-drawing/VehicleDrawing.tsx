"use client";

import dynamic from "next/dynamic";
import { Component, type ComponentType } from "react";
import { type Drawing, DRAWINGS, type Mark } from "@/lib/damage";
import { corners } from "./Corners";
import type { DrawingProps, Pick } from "./picking";

// A file that did not come fails as it is drawn, not as it loads: refused as a live fetch was answered, React left the whole page without its scripts (F3-B).
const missing = (why: unknown) =>
  function MissingDrawing(): never {
    throw why;
  };

// A vehicle's drawing in step 5 (docs/f2.md, R8): each one is a file of its own, and only the one shown is loaded.
const DRAWN: Record<Drawing, ComponentType<DrawingProps>> = {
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

// A drawing whose file did not come leaves the step standing: its list marks too.
class Loaded extends Component<
  { children: React.ReactNode; onFailed?: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch() {
    this.props.onFailed?.();
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="rounded-control border-2 border-dashed border-border-field px-4 py-5 text-ink-muted">
        No se pudo cargar el dibujo. Marque los daños en la lista.
      </p>
    );
  }
}

/** A vehicle's drawing with its marks, to choose parts on; `onFailed` when its file did not come. */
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
  const Drawn = DRAWN[drawing];
  return (
    <Loaded key={drawing} onFailed={onFailed}>
      <Drawn zones={DRAWINGS[drawing]} marks={marks} pick={pick} />
    </Loaded>
  );
}

"use client";

import dynamic from "next/dynamic";
import { Component, type ComponentType } from "react";
import { type Drawing, DRAWINGS, type Mark } from "@/lib/damage";
import { corners } from "./Corners";
import type { DrawingProps, Pick } from "./picking";
import { unfolded } from "./Unfolded";

// A vehicle's drawing in step 5 (docs/f2.md, R8): each one is a file of its own, and only the one shown is loaded.
const DRAWN: Record<Drawing, ComponentType<DrawingProps>> = {
  car: dynamic(() => import("./views/car").then(corners)),
  suv: dynamic(() => import("./views/suv").then(corners)),
  van: dynamic(() => import("./views/van").then(corners)),
  pickup: dynamic(() => import("./views/pickup").then(corners)),
  truck: dynamic(() => import("./flat/truck").then(unfolded)),
  tractor: dynamic(() => import("./flat/tractor").then(unfolded)),
  bus: dynamic(() => import("./flat/bus").then(unfolded)),
  motorcycle: dynamic(() => import("./flat/motorcycle").then(unfolded)),
  quad: dynamic(() => import("./flat/quad").then(unfolded)),
  other: dynamic(() => import("./flat/other").then(unfolded)),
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

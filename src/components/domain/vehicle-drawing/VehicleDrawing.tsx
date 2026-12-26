"use client";

import dynamic from "next/dynamic";
import { Component, type ComponentType } from "react";
import { type Drawing, DRAWINGS, type Mark } from "@/lib/damage";
import { cn } from "@/lib/utils";
import { corners } from "./Corners";
import type { DrawingProps, Pick } from "./picking";
import { unfolded } from "./Unfolded";

// A vehicle's drawing (docs/f2.md, R8): each one is a file of its own, and only the one shown is loaded.
const FROM_CORNERS = {
  car: dynamic(() => import("./views/car").then(corners)),
  suv: dynamic(() => import("./views/suv").then(corners)),
  van: dynamic(() => import("./views/van").then(corners)),
  pickup: dynamic(() => import("./views/pickup").then(corners)),
};
const DRAWN: Record<Drawing, ComponentType<DrawingProps>> = {
  ...FROM_CORNERS,
  truck: dynamic(() => import("./flat/truck").then(unfolded)),
  tractor: dynamic(() => import("./flat/tractor").then(unfolded)),
  bus: dynamic(() => import("./flat/bus").then(unfolded)),
  motorcycle: dynamic(() => import("./flat/motorcycle").then(unfolded)),
  quad: dynamic(() => import("./flat/quad").then(unfolded)),
  other: dynamic(() => import("./flat/other").then(unfolded)),
};

/** Whether a drawing shows its vehicle from the four corners; the others are still unfolded. */
export const fromCorners = (drawing: Drawing) => drawing in FROM_CORNERS;

// A drawing whose file did not come leaves the page standing: its marks are in the list beside it.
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
        No se pudo cargar el dibujo.
        {this.props.onFailed && " Marque los daños en la lista."}
      </p>
    );
  }
}

/** A vehicle's drawing with its marks: to choose parts on, with `pick`; `onFailed` when its file did not come. */
export function VehicleDrawing({
  drawing,
  marks,
  pick,
  onFailed,
  className,
}: {
  drawing: Drawing;
  marks: readonly Mark[];
  pick?: Pick;
  onFailed?: () => void;
  className?: string;
}) {
  const Drawn = DRAWN[drawing];
  return (
    <div className={className}>
      <Loaded key={drawing} onFailed={onFailed}>
        <Drawn zones={DRAWINGS[drawing]} marks={marks} pick={pick} />
      </Loaded>
    </div>
  );
}

/** A drawing to read, its marks' list beside it where there is room. */
export function DrawnMarks({
  drawing,
  marks,
  children,
}: {
  drawing: Drawing;
  marks: readonly Mark[];
  children: React.ReactNode;
}) {
  const angled = fromCorners(drawing);
  return (
    <div className="@container">
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] items-start gap-5",
          angled
            ? "@xl:grid-cols-[20rem_minmax(0,1fr)]"
            : "@md:grid-cols-[13rem_minmax(0,1fr)]",
        )}
      >
        <VehicleDrawing
          drawing={drawing}
          marks={marks}
          className={cn("mx-auto w-full", angled ? "max-w-md" : "max-w-52")}
        />
        {children}
      </div>
    </div>
  );
}

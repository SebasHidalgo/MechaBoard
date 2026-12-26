import { useState } from "react";
import { zoneLabel } from "@/lib/damage";
import type { Geometry } from "./flat/sketch";
import { PartButton } from "./PartButton";
import type { DrawingProps } from "./picking";
import { FLAT, unfoldedAt, UnfoldedView } from "./UnfoldedView";

// A vehicle unfolded (docs/f2.md, R8), to choose its zones on.

function UnfoldedDrawing({
  g,
  zones,
  marks,
  pick,
}: DrawingProps & { g: Geometry }) {
  const [focused, setFocused] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className={FLAT}>
      <UnfoldedView
        g={g}
        marks={marks}
        handling={{
          active: pick.active,
          focused,
          hovered: pick.held ? null : over,
          onZone: pick.live && !pick.held ? pick.onZone : undefined,
          onHover: setOver,
        }}
      />
      {pick.live &&
        zones.map((zone) => (
          <PartButton
            key={zone}
            zone={zone}
            marks={marks}
            pick={pick}
            style={unfoldedAt(g, zone)}
            onFocused={setFocused}
          />
        ))}
      <p
        aria-hidden="true"
        data-zone-focused
        className="absolute inset-x-0 top-full mt-2 text-center text-app-label font-bold"
      >
        {focused && zoneLabel(focused)}
      </p>
    </div>
  );
}

/** A vehicle's unfolded picture as its drawing. */
export const unfolded = ({ default: g }: { default: Geometry }) =>
  function Drawing(props: DrawingProps) {
    return <UnfoldedDrawing g={g} {...props} />;
  };

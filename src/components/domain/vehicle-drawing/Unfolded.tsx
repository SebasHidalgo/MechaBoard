import { useId, useState } from "react";
import { zoneLabel } from "@/lib/damage";
import { cn } from "@/lib/utils";
import type { Geometry, ZoneShape } from "./flat/sketch";
import { PartButton } from "./PartButton";
import type { DrawingProps } from "./picking";
import { placed } from "./placing";

// A vehicle unfolded (docs/f2.md, R8): the types whose four corners are not drawn yet.

/** Where a zone's mark sits, for a button placed over the drawing. */
const unfoldedAt = (g: Geometry, zone: string) =>
  placed(g, g.zones.find((z) => z.zone === zone)?.at ?? [0, 0]);

const zoneOf = (e: React.SyntheticEvent) =>
  (e.target as Element).closest<SVGElement>("[data-zone]");

function UnfoldedDrawing({
  g,
  zones,
  marks,
  pick,
}: DrawingProps & { g: Geometry }) {
  const id = useId().replace(/[^\w-]/g, "");
  const [focused, setFocused] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const numbers = new Map(marks.map((m, i) => [m.zone, i + 1]));
  const active = pick?.active;
  // The zone under a mouse: every shape of it is tinted, from its hit area too.
  const hovered = pick?.held ? null : over;
  const onZone = pick?.live && !pick.held ? pick.onZone : undefined;
  const cut = (shape: ZoneShape) =>
    shape.clip === undefined ? undefined : `url(#${id}c${shape.clip})`;
  const fill = (zone: string) =>
    numbers.has(zone)
      ? "fill-danger-soft"
      : zone === active || zone === hovered
        ? "fill-surface-sunken"
        : cn("fill-surface-raised", onZone && "active:fill-surface-sunken");
  // A ring inside a shape's own edge: a stroke twice as wide, cut to the shape.
  const ring = (shape: ZoneShape, i: number, strokes: [string, number][]) => (
    <g key={i} clipPath={cut(shape)}>
      <clipPath id={`${id}r${i}`}>
        <path d={shape.d} />
      </clipPath>
      {strokes.map(([stroke, width]) => (
        <path
          key={stroke}
          d={shape.d}
          clipPath={`url(#${id}r${i})`}
          strokeWidth={width * 2}
          className={cn("fill-none", stroke)}
        />
      ))}
    </g>
  );
  return (
    <div className="relative mx-auto w-full max-w-104 select-none">
      <svg
        viewBox={`0 0 ${g.width} ${g.height}`}
        aria-hidden="true"
        focusable="false"
        className="block h-auto w-full"
        {...(onZone && {
          onClick: (e) => {
            const shape = zoneOf(e);
            if (shape?.dataset.zone) onZone(shape.dataset.zone, shape);
          },
          // A finger hovers over nothing: its tint would stay after the tap.
          onPointerOver: (e) =>
            e.pointerType === "mouse" &&
            setOver(zoneOf(e)?.dataset.zone ?? null),
          onPointerLeave: () => setOver(null),
        })}
      >
        <defs>
          {g.clips.map((d, i) => (
            <clipPath key={i} id={`${id}c${i}`}>
              <path d={d} />
            </clipPath>
          ))}
        </defs>
        <g
          strokeLinejoin="round"
          className={cn("stroke-border-field", onZone && "cursor-pointer")}
        >
          {g.zones.map((shape, i) => (
            <path
              key={i}
              d={shape.d}
              clipPath={cut(shape)}
              data-zone={shape.zone}
              data-marked={numbers.has(shape.zone) ? "" : undefined}
              strokeWidth={shape.clip === undefined ? 1.5 : 1}
              className={cn(
                fill(shape.zone),
                shape.clip === undefined && "stroke-border-strong",
              )}
            />
          ))}
          {g.zones.map(
            (shape, i) =>
              shape.hit && (
                <path
                  key={i}
                  d={shape.hit}
                  data-zone={shape.zone}
                  data-hit=""
                  className="fill-transparent stroke-none"
                />
              ),
          )}
        </g>
        <g className="pointer-events-none" strokeLinejoin="round">
          <path
            d={g.tint.join(" ")}
            className="fill-surface-sunken stroke-border-field"
          />
          <path
            d={g.lines.join(" ")}
            strokeLinecap="round"
            className="fill-none stroke-border-field"
          />
          <path
            d={g.clips.join(" ")}
            strokeWidth={1.75}
            className="fill-none stroke-border-strong"
          />
          {g.zones.map((shape, i) =>
            shape.zone === focused
              ? ring(shape, i, [
                  ["stroke-focus", 5],
                  ["stroke-surface-raised", 2],
                ])
              : shape.zone === active
                ? ring(shape, i, [["stroke-border-strong", 3]])
                : null,
          )}
        </g>
      </svg>
      {/* Each mark's number over its zone, never scaled with the picture: E's smallest size at any width (F2-H3). */}
      {[...numbers].map(([zone, number]) => (
        <span
          key={zone}
          aria-hidden="true"
          data-number={zone}
          className="pointer-events-none absolute grid size-5.5 -translate-1/2 place-items-center rounded-pill border-[1.5px] border-surface-raised bg-danger font-sans numeric text-app-meta leading-none font-bold text-danger-ink"
          style={unfoldedAt(g, zone)}
        >
          {number}
        </span>
      ))}
      {/* The views' names over the picture, never scaled with it: E's smallest size at any width (F2-H2). */}
      {g.labels.map(({ text, at }) => (
        <span
          key={text}
          aria-hidden="true"
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full font-sans text-app-meta leading-none font-semibold whitespace-nowrap text-ink-muted"
          style={placed(g, at)}
        >
          {text}
        </span>
      ))}
      {pick?.live &&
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
      {pick && (
        <p
          aria-hidden="true"
          data-zone-focused
          className="absolute inset-x-0 top-full mt-2 text-center text-app-label font-bold"
        >
          {focused && zoneLabel(focused)}
        </p>
      )}
    </div>
  );
}

/** A vehicle's unfolded picture as its drawing. */
export const unfolded = ({ default: g }: { default: Geometry }) =>
  function Drawing(props: DrawingProps) {
    return <UnfoldedDrawing g={g} {...props} />;
  };

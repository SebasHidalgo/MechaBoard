import { useId } from "react";
import { type DamageKind, kindLabel } from "@/lib/damage";
import { cn } from "@/lib/utils";
import type { Item, View } from "./types";

// One view of the car: a picture only, as today's drawing; the buttons that name its zones are the caller's.

export type Marked = Map<string, { number: number; kind: DamageKind }>;
type Pointed = {
  active: string | null;
  focused: string | null;
  hovered: string | null;
};

const TONES: Record<string, string> = {
  soft: "fill-border-subtle/45",
  mid: "fill-border-subtle/80",
  low: "fill-surface-inverse/80",
  glass: "fill-surface-inverse",
  pane: "fill-surface-inverse-hover",
  shine: "fill-ink-inverse-muted/25",
  deep: "fill-surface-inverse",
  fin: "fill-surface-inverse",
  disc: "fill-border-inverse",
  tail: "fill-border-field",
  ground: "fill-border-subtle",
};
const LIGHT = "fill-surface-raised";
const LINES: Record<string, string> = {
  gap: "stroke-border-strong",
  wiper: "stroke-ink-inverse-muted",
};

const pct = (part: number, whole: number) => `${(part / whole) * 100}%`;
export const placed = (view: View, [x, y]: number[]) => ({
  left: pct(x, view.width),
  top: pct(y, view.height),
});

// A label by the picture's side stops at it: past it, a phone's page would scroll sideways.
const inside = (view: View, tag: number[], label: string) => {
  const half = `(${(label.length * 0.28).toFixed(2)}em + 1.125rem)`;
  const { left, top } = placed(view, tag);
  return { left: `clamp(${half}, ${left}, 100% - ${half})`, top };
};

export function CarView({
  view,
  marked,
  active,
  focused,
  hovered,
  onZone,
  onHover,
}: Pointed & {
  view: View;
  marked: Marked;
  onZone: (zone: string) => void;
  onHover: (zone: string | null) => void;
}) {
  const id = useId().replace(/[^\w-]/g, "");
  const lit = (zone: string) => zone === active || zone === hovered;
  const paint = ({ zone, base, of, tone }: Item) => {
    const mine = zone ?? of;
    const dark = base ? base !== "body" : true;
    if (!mine) return cn("pointer-events-none", TONES[tone ?? ""] ?? LIGHT);
    if (marked.has(mine)) return "fill-danger-soft";
    if (lit(mine)) return dark ? "fill-border-inverse" : "fill-surface-sunken";
    return cn(
      dark ? "active:fill-border-inverse" : "active:fill-surface-sunken",
      base ? (dark ? "fill-surface-inverse" : LIGHT) : TONES[tone ?? ""],
    );
  };
  // Rings run inside a shape's own edge: a stroke twice as wide, cut to the shape.
  const rings = (zone: string): [string, number][] =>
    zone === focused
      ? [
          ["stroke-focus", 5],
          ["stroke-surface-raised", 2],
        ]
      : zone === active
        ? [["stroke-border-strong", 2.5]]
        : marked.has(zone)
          ? [["stroke-danger", 2]]
          : [];
  const zoneOf = (e: React.SyntheticEvent) =>
    (e.target as Element).closest<SVGElement>("[data-zone]")?.dataset.zone ??
    null;
  const tags = Object.entries({ ...view.also, ...view.spots });
  return (
    <div className="relative select-none">
      <svg
        viewBox={`0 0 ${view.width} ${view.height}`}
        aria-hidden="true"
        focusable="false"
        className="block h-auto w-full"
        onClick={(e) => {
          const zone = zoneOf(e);
          if (zone) onZone(zone);
        }}
        // A finger hovers over nothing: its tint would stay after the tap.
        onPointerOver={(e) => e.pointerType === "mouse" && onHover(zoneOf(e))}
        onPointerLeave={() => onHover(null)}
      >
        <defs>
          {view.patches.map((p, i) => (
            <clipPath key={i} id={`${id}p${i}`}>
              <path d={p.clip} />
            </clipPath>
          ))}
        </defs>
        {view.patches.map(
          (p, i) =>
            p.bare &&
            p.items[0].tone === "ground" && (
              <path key={i} d={p.clip} className={TONES.ground} />
            ),
        )}
        {/* The whole car's outline: every part's edge, drawn thick under all of them. */}
        <path
          d={view.patches.map((p) => (p.bare ? "" : p.clip)).join("")}
          strokeWidth={4}
          strokeLinejoin="round"
          className="pointer-events-none fill-none stroke-border-strong"
        />
        <g strokeLinejoin="round" strokeLinecap="round">
          {view.patches.map((p, i) => {
            if (p.items[0].tone === "ground") return null;
            const ringed = p.items.flatMap((item, j) =>
              item.zone && rings(item.zone).length
                ? [{ d: item.d ?? p.clip, zone: item.zone, j }]
                : [],
            );
            return (
              <g key={i}>
                <g clipPath={`url(#${id}p${i})`}>
                  {p.items.map((item, j) =>
                    item.line ? (
                      <path
                        key={j}
                        d={item.d ?? p.clip}
                        strokeWidth={item.line === "gap" ? 1 : 0.75}
                        className={cn(
                          "pointer-events-none fill-none",
                          LINES[item.line] ?? "stroke-border-field",
                        )}
                      />
                    ) : (
                      <path
                        key={j}
                        d={item.d ?? p.clip}
                        data-zone={item.zone ?? item.of}
                        className={cn(
                          (item.zone ?? item.of) && "cursor-pointer",
                          paint(item),
                        )}
                      />
                    ),
                  )}
                  {ringed.map(({ d, zone, j }) => (
                    <g key={`r${j}`} className="pointer-events-none">
                      <clipPath id={`${id}r${i}-${j}`}>
                        <path d={d} />
                      </clipPath>
                      {/* The part's own edge, and the car's edge where the part ends there. */}
                      {rings(zone).map(([stroke, width]) => (
                        <path
                          key={stroke}
                          d={d === p.clip ? d : d + p.clip}
                          clipPath={`url(#${id}r${i}-${j})`}
                          strokeWidth={width * 2}
                          className={cn("fill-none", stroke)}
                        />
                      ))}
                    </g>
                  ))}
                </g>
                {p.edge && (
                  <path
                    d={p.clip}
                    strokeWidth={1}
                    className="pointer-events-none fill-none stroke-border-strong"
                  />
                )}
              </g>
            );
          })}
          {Object.entries(view.spots).map(
            ([zone, { hit }]) =>
              hit && (
                <path
                  key={zone}
                  d={hit}
                  data-zone={zone}
                  data-hit=""
                  className="cursor-pointer fill-transparent"
                />
              ),
          )}
        </g>
      </svg>
      {view.labels.map(({ text, at }) => (
        <span
          key={text}
          aria-hidden="true"
          className="pointer-events-none absolute -translate-1/2 font-sans text-app-meta leading-none font-semibold whitespace-nowrap text-ink-muted"
          style={placed(view, at)}
        >
          {text}
        </span>
      ))}
      {tags.map(([zone, { tag }]) => {
        const mark = marked.get(zone);
        return (
          mark && (
            <span
              key={zone}
              aria-hidden="true"
              data-tag={zone}
              className="pointer-events-none absolute flex -translate-1/2 items-center gap-1 rounded-pill border-[1.5px] border-surface-raised bg-danger py-[3px] pr-2 pl-[3px] font-sans numeric text-app-meta leading-none font-bold whitespace-nowrap text-danger-ink"
              style={inside(view, tag, `${mark.number}${kindLabel(mark.kind)}`)}
            >
              <span className="grid h-4 min-w-4 place-items-center rounded-pill bg-surface-raised px-[3px] text-danger">
                {mark.number}
              </span>
              {kindLabel(mark.kind)}
            </span>
          )
        );
      })}
    </div>
  );
}

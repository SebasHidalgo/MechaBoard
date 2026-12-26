import { useId } from "react";
import { type DamageKind, kindLabel, zoneLabel } from "@/lib/damage";
import { cn } from "@/lib/utils";
import type { Item, View } from "./types";

// One view of the car: a picture only, as today's drawing; the buttons that name its zones are the caller's.

export type Marked = Map<string, { number: number; kind: DamageKind }>;

const TONES: Record<string, string> = {
  soft: "mix-blend-multiply fill-border-subtle/45",
  mid: "mix-blend-multiply fill-border-subtle/80",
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

// A label as far along itself as its place is along the picture: over that place, and never past an edge.
const along = (view: View, at: number[]) => {
  const { left, top } = placed(view, at);
  return { left, top, "--along": `-${left}` } as React.CSSProperties;
};

/** A part's name on an ink label that points at it, from above or, by the picture's top, from below. */
function Name({ view, zone }: { view: View; zone: string }) {
  const { top, foot } = view.zones[zone];
  const under = top[1] < 44;
  const at = under ? foot : top;
  const name = zoneLabel(zone);
  return (
    <div aria-hidden="true" data-name={zone}>
      <span
        className={cn(
          "absolute z-raised translate-x-(--along) rounded-control border-2 border-surface-raised bg-surface-inverse px-3 py-1.5 text-app-label leading-tight font-bold whitespace-nowrap text-ink-inverse",
          under ? "mt-1.5" : "-mt-1.5 -translate-y-full",
        )}
        style={along(view, at)}
      >
        {name}
      </span>
      <span
        className={cn(
          "absolute z-raised size-3 -translate-x-1/2 rotate-45 bg-surface-inverse",
          under ? "mt-1" : "-mt-4",
        )}
        style={placed(view, at)}
      />
    </div>
  );
}

export function CarView({
  view,
  marked,
  lit,
  focused,
  hovered,
  named,
  onZone,
  onPress,
  onHover,
}: {
  view: View;
  marked: Marked;
  // The parts filled as open: the one being edited, and the one under a finger.
  lit: (string | null)[];
  focused: string | null;
  hovered: string | null;
  named: string[];
  onZone: (zone: string) => void;
  onPress: (zone: string | null) => void;
  onHover: (zone: string | null) => void;
}) {
  const id = useId().replace(/[^\w-]/g, "");
  const paint = ({ zone, base, of, tone }: Item) => {
    const mine = zone ?? of;
    const dark = base ? base !== "body" : true;
    if (!mine) return TONES[tone ?? ""] ?? LIGHT;
    if (lit.includes(mine)) return "fill-accent";
    if (marked.has(mine)) return "fill-danger";
    if (mine === hovered)
      return dark ? "fill-border-inverse" : "fill-surface-sunken";
    return base ? (dark ? "fill-surface-inverse" : LIGHT) : TONES[tone ?? ""];
  };
  // Every part's edge once it is chosen, marked or focused: the widest line first, the last one over it.
  const rings = (zone: string): [string, number][] =>
    zone === focused
      ? [
          ["stroke-focus", 7],
          ["stroke-surface-raised", 3],
        ]
      : lit.includes(zone)
        ? [
            ["stroke-surface-raised", 6],
            ["stroke-border-strong", 3],
          ]
        : marked.has(zone)
          ? [
              ["stroke-surface-raised", 3.5],
              ["stroke-border-strong", 1.5],
            ]
          : [];
  const zoneOf = (e: React.SyntheticEvent) =>
    (e.target as Element).closest<SVGElement>("[data-zone]")?.dataset.zone ??
    null;
  const zones = Object.entries(view.zones);
  // The open part's edge goes over a marked neighbour's.
  const ringed = zones
    .filter(([zone]) => rings(zone).length)
    .sort(([a], [b]) => rings(a)[0][1] - rings(b)[0][1]);
  return (
    <div className="relative select-none">
      <svg
        viewBox={`0 0 ${view.width} ${view.height}`}
        aria-hidden="true"
        focusable="false"
        className="pointer-events-none block h-auto w-full touch-manipulation [-webkit-tap-highlight-color:transparent]"
        onClick={(e) => {
          const zone = zoneOf(e);
          if (zone) onZone(zone);
        }}
        onPointerDown={(e) => onPress(zoneOf(e))}
        // The click right after opens it; a press that opens nothing lets go here.
        onPointerUp={() => setTimeout(() => onPress(null), 120)}
        onPointerCancel={() => onPress(null)}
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
          <mask id={`${id}far`} maskUnits="userSpaceOnUse">
            <rect width="100%" height="100%" className="fill-surface-raised" />
            <path
              d={zones.map(([, { d, far }]) => (far ? "" : d)).join("")}
              className="fill-surface-inverse"
            />
          </mask>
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
          className="fill-none stroke-border-strong"
        />
        <g strokeLinejoin="round" strokeLinecap="round">
          {view.patches.map(
            (p, i) =>
              p.items[0].tone !== "ground" && (
                <g key={i}>
                  <g clipPath={`url(#${id}p${i})`}>
                    {p.items.map((item, j) =>
                      item.line ? (
                        <path
                          key={j}
                          d={item.d ?? p.clip}
                          strokeWidth={item.line === "gap" ? 1 : 0.75}
                          className={cn(
                            "fill-none",
                            LINES[item.line] ?? "stroke-border-field",
                          )}
                        />
                      ) : (
                        <path
                          key={j}
                          d={item.d ?? p.clip}
                          className={paint(item)}
                        />
                      ),
                    )}
                  </g>
                  {p.edge && (
                    <path
                      d={p.clip}
                      strokeWidth={1}
                      className="fill-none stroke-border-strong"
                    />
                  )}
                </g>
              ),
          )}
          {/* A part too small to tap here fades into the page, unless it holds a mark. */}
          <g mask={`url(#${id}far)`} className="opacity-65">
            {zones.map(
              ([zone, { d, far, thin }]) =>
                far &&
                !thin &&
                !marked.has(zone) &&
                !lit.includes(zone) && (
                  <path
                    key={zone}
                    d={d}
                    data-far={zone}
                    strokeWidth={5}
                    className="fill-surface stroke-surface"
                  />
                ),
            )}
          </g>
          {ringed.map(([zone, { d }]) => (
            <g key={zone}>
              {rings(zone).map(([stroke, width]) => (
                <path
                  key={stroke}
                  d={d}
                  strokeWidth={width}
                  className={cn("fill-none", stroke)}
                />
              ))}
            </g>
          ))}
        </g>
        {/* What a finger gets: the parts large enough here, then the room round the small ones. */}
        <g className="pointer-events-auto cursor-pointer fill-transparent">
          {zones.map(
            ([zone, { d, far }]) =>
              !far && <path key={zone} d={d} data-zone={zone} />,
          )}
          {zones.map(
            ([zone, { room }]) =>
              room && <path key={zone} d={room} data-zone={zone} />,
          )}
        </g>
      </svg>
      {zones.map(([zone, { tag }]) => {
        const mark = marked.get(zone);
        return (
          mark &&
          tag && (
            <span
              key={zone}
              aria-hidden="true"
              data-tag={zone}
              className="pointer-events-none absolute flex translate-x-(--along) -translate-y-1/2 items-center gap-1 rounded-pill border-2 border-border-strong bg-surface-raised py-0.5 pr-2 pl-0.5 numeric text-app-meta leading-none font-bold whitespace-nowrap text-ink"
              style={
                {
                  ...placed(view, tag),
                  "--along":
                    tag[0] % view.width ? "-50%" : pct(-tag[0], view.width),
                } as React.CSSProperties
              }
            >
              <span className="grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-danger px-1 text-danger-ink">
                {mark.number}
              </span>
              {kindLabel(mark.kind)}
            </span>
          )
        );
      })}
      <div className="pointer-events-none">
        {named.map((zone) => (
          <Name key={zone} view={view} zone={zone} />
        ))}
      </div>
    </div>
  );
}

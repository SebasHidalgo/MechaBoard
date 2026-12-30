import { useId } from "react";
import { type Mark, zoneLabel } from "@/lib/damage";
import { cn } from "@/lib/utils";
import { type Corner, placed, spread, tagged } from "./placing";
import type { Item, View } from "./types";

// A vehicle from one of its corners (docs/design-system.md, "The vehicle's drawing"): a picture only; the buttons that name its parts are the caller's.

export const TITLES: Record<Corner, string> = {
  front_left: "El frente y el lado izquierdo",
  back_right: "Atrás y el lado derecho",
  front_right: "El frente y el lado derecho",
  back_left: "Atrás y el lado izquierdo",
};
export function Title({
  corner,
  className,
}: {
  corner: Corner;
  className?: string;
}) {
  return (
    <p className={cn("text-app-label font-bold", className)}>
      {TITLES[corner]}
    </p>
  );
}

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
// What a part is made of, unmarked: its fill, and the one under a mouse.
const BASES: Record<string, [plain: string, hovered: string]> = {
  body: [LIGHT, "fill-surface-sunken"],
  lamp: [LIGHT, "fill-surface-sunken"],
  tail: ["fill-border-field", "fill-ink-muted"],
};
const DARK: [string, string] = ["fill-surface-inverse", "fill-border-inverse"];
const LINES: Record<string, string> = {
  gap: "stroke-border-strong",
  wiper: "stroke-ink-inverse-muted",
};

/** What a person does on a view: the parts they are at, and what each finger or mouse asks. */
export type Acting = {
  // The parts filled as chosen: first the open one, then the one under a finger.
  lit: (string | null)[];
  focused: string | null;
  hovered: string | null;
  // The parts named over the picture.
  named: string[];
  onZone?: (zone: string, shape: Element) => void;
  onPress: (zone: string | null) => void;
  onHover: (zone: string | null) => void;
};

// A label as far along itself as its place is along the picture: over that place, and never past an edge.
const along = (view: View, at: number[]) => {
  const { left, top } = placed(view, at);
  return { left, top, "--along": `-${left}` } as React.CSSProperties;
};

/** A part's name on an ink label that points at it, from above or, by the picture's top, from below. */
function Name({
  view,
  zone,
  open,
}: {
  view: View;
  zone: string;
  // The open part: from 640 px its pop-up already says its name.
  open: boolean;
}) {
  const { top, foot } = view.zones[zone];
  const under = top[1] < 44;
  const at = under ? foot : top;
  return (
    <div aria-hidden="true" className={cn(open && "sm:hidden")}>
      <span
        data-name={zone}
        className={cn(
          "absolute z-raised translate-x-(--along) rounded-control border-2 border-surface-raised bg-surface-inverse px-3 py-1.5 text-app-label leading-tight font-bold whitespace-nowrap text-ink-inverse",
          under ? "mt-1.5" : "-mt-1.5 -translate-y-full",
        )}
        style={along(view, at)}
      >
        {zoneLabel(zone)}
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

const zoneOf = (e: React.SyntheticEvent) =>
  (e.target as Element).closest<SVGElement>("[data-zone]");

export function CornerView({
  view,
  marks,
  acting,
  gap = 0,
}: {
  view: View;
  marks: readonly Mark[];
  // Only where its parts can be chosen: a view to read has none.
  acting?: Acting;
  // What each number takes where the view is drawn small, in its own units.
  gap?: number;
}) {
  const id = useId().replace(/[^\w-]/g, "");
  const marked = new Set(marks.map((m) => m.zone));
  const { lit = [], focused, hovered, named = [], onZone } = acting ?? {};
  const paint = ({ zone, base, of, tone }: Item) => {
    const mine = zone ?? of;
    if (mine && lit.includes(mine)) return "fill-accent";
    if (mine && marked.has(mine)) return "fill-danger";
    if (!base) return TONES[tone ?? ""] ?? LIGHT;
    return (BASES[base] ?? DARK)[mine === hovered ? 1 : 0];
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
  const zones = Object.entries(view.zones);
  // The open part's edge goes over a marked neighbour's.
  const ringed = zones
    .filter(([zone]) => rings(zone).length)
    .sort(([a], [b]) => rings(a)[0][1] - rings(b)[0][1]);
  return (
    <div className="@container relative select-none">
      <svg
        viewBox={`0 0 ${view.width} ${view.height}`}
        aria-hidden="true"
        focusable="false"
        className="pointer-events-none block h-auto w-full touch-manipulation [-webkit-tap-highlight-color:transparent]"
        {...(acting &&
          onZone && {
            onClick: (e) => {
              const shape = zoneOf(e);
              if (shape?.dataset.zone) onZone(shape.dataset.zone, shape);
            },
            onPointerDown: (e) =>
              acting.onPress(zoneOf(e)?.dataset.zone ?? null),
            // The click right after opens it; a press that opens nothing lets go here.
            onPointerUp: () => setTimeout(() => acting.onPress(null), 120),
            onPointerCancel: () => acting.onPress(null),
            // A finger hovers over nothing: its tint would stay after the tap.
            onPointerOver: (e) =>
              e.pointerType === "mouse" &&
              acting.onHover(zoneOf(e)?.dataset.zone ?? null),
            onPointerLeave: () => acting.onHover(null),
          })}
      >
        <defs>
          {view.patches.map((p, i) => (
            <clipPath key={i} id={`${id}p${i}`}>
              <path d={p.clip} />
            </clipPath>
          ))}
          {acting && (
            <mask id={`${id}far`} maskUnits="userSpaceOnUse">
              <rect
                width="100%"
                height="100%"
                className="fill-surface-raised"
              />
              <path
                d={zones.map(([, { d, far }]) => (far ? "" : d)).join("")}
                className="fill-surface-inverse"
              />
            </mask>
          )}
        </defs>
        {view.patches.map(
          (p, i) =>
            p.bare &&
            p.items[0].tone === "ground" && (
              <path key={i} d={p.clip} className={TONES.ground} />
            ),
        )}
        {/* The whole vehicle's outline: every part's edge, drawn thick under all of them. */}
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
          {acting && (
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
                      className="fill-surface stroke-surface lg:fill-surface-raised lg:stroke-surface-raised"
                    />
                  ),
              )}
            </g>
          )}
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
        <g
          className={cn(
            "fill-transparent",
            onZone && "pointer-events-auto cursor-pointer",
          )}
        >
          {zones.map(
            ([zone, { d, far }]) =>
              !far && (
                <path
                  key={zone}
                  d={d}
                  data-zone={zone}
                  data-marked={marked.has(zone) ? "" : undefined}
                />
              ),
          )}
          {onZone &&
            zones.map(
              ([zone, { room }]) =>
                room && (
                  <path key={zone} d={room} data-zone={zone} data-room="" />
                ),
            )}
        </g>
      </svg>
      {spread(tagged(view, marks, !!acting), gap, view).map(
        ({ zone, number, at, words, before }) => (
          <span
            key={zone}
            aria-hidden="true"
            data-number={zone}
            className={cn(
              "pointer-events-none absolute flex -translate-y-1/2 items-center rounded-pill border-2 border-border-strong bg-surface-raised numeric text-app-meta leading-none font-bold whitespace-nowrap text-ink",
              before
                ? "translate-x-[calc(0.75rem-100%)] flex-row-reverse"
                : "-translate-x-3",
            )}
            style={placed(view, at)}
          >
            <span className="grid size-5 place-items-center rounded-pill bg-danger text-danger-ink">
              {number}
            </span>
            {/* Under the size its place was measured at, the number alone. */}
            {words && (
              <span className="px-1.5 @max-[20.25rem]:hidden">{words}</span>
            )}
          </span>
        ),
      )}
      <div className="pointer-events-none">
        {named.map((zone) => (
          <Name
            key={zone}
            view={view}
            zone={zone}
            open={zone === lit[0] && zone !== focused}
          />
        ))}
      </div>
    </div>
  );
}

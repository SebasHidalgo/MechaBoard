import { ArrowsLeftRight } from "@phosphor-icons/react/dist/ssr";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { type Acting, CornerView, Title, TITLES } from "./CornerView";
import { PartButton } from "./PartButton";
import type { DrawingProps } from "./picking";
import { type Corner, CORNERS, isNear, placed } from "./placing";
import type { Views } from "./types";

// A vehicle from its four corners (docs/design-system.md, "The vehicle's drawing"): two at a time and «Ver el otro lado», the four from 1024 px.

// The two pairs «Ver el otro lado» swaps: between them, every part is near once or more.
const PAIRS = [
  ["front_left", "back_right"],
  ["front_right", "back_left"],
] as const;
// Where each corner stands: its pair's place, then from 1024 px the fronts over the backs, each side in its column.
const AREAS: Record<Corner, [name: string, picture: string]> = {
  front_left: [
    "[grid-area:first-name] lg:[grid-area:front-left-name]",
    "[grid-area:first] lg:[grid-area:front-left]",
  ],
  back_right: [
    "[grid-area:second-name] lg:[grid-area:back-right-name]",
    "[grid-area:second] lg:[grid-area:back-right]",
  ],
  front_right: [
    "[grid-area:first-name] lg:[grid-area:front-right-name]",
    "[grid-area:first] lg:[grid-area:front-right]",
  ],
  back_left: [
    "[grid-area:second-name] lg:[grid-area:back-left-name]",
    "[grid-area:second] lg:[grid-area:back-left]",
  ],
};
const FOUR = "(min-width: 64rem)";

function Chosen({
  views,
  zones,
  marks,
  pick,
}: DrawingProps & { views: Views }) {
  const { active, live, held, onZone } = pick;
  const [pressed, setPressed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  // Null until the first swap: the page's first picture does not slide in.
  const [side, setSide] = useState<0 | 1 | null>(null);
  const four = useMedia(FOUR);
  const near = (zone: string) =>
    PAIRS[side ?? 0].some((corner) => isNear(views[corner], zone));
  // Whether the side was asked for: only then is it announced.
  const [told, setTold] = useState(false);
  // A part opened or reached by the keyboard turns the drawing to the side where it is near; one open as the four become two, too.
  const [turnedFor, setTurnedFor] = useState<string | null>(null);
  const at = four ? null : (focused ?? active);
  if (at !== turnedFor) {
    setTurnedFor(at);
    if (at && !near(at)) {
      setSide(side ? 0 : 1);
      setTold(false);
    }
  }
  const visible: readonly Corner[] = four ? CORNERS : PAIRS[side ?? 0];
  const homeOf = (zone: string) =>
    [...visible, ...CORNERS].find((corner) => isNear(views[corner], zone)) ??
    CORNERS[0];
  const swap = () => {
    setHovered(null);
    setSide(side ? 0 : 1);
    setTold(true);
  };
  const names = [...new Set([active, focused ?? hovered])];
  const faded = PAIRS[side ?? 0].some((corner) =>
    Object.values(views[corner].zones).some(({ far, thin }) => far && !thin),
  );
  const acting: Omit<Acting, "named"> = {
    lit: [active, pressed],
    focused,
    hovered,
    onZone:
      live && !held
        ? (zone, shape) => {
            setPressed(null);
            onZone(zone, shape);
          }
        : undefined,
    onPress: setPressed,
    onHover: setHovered,
  };
  return (
    <div className="relative grid grid-cols-[minmax(0,1fr)] gap-y-1 overflow-x-clip [grid-template-areas:'first-name'_'first'_'swap'_'second-name'_'second'] md:grid-cols-2 md:[grid-template-areas:'swap_swap'_'first-name_second-name'_'first_second'] lg:[grid-template-areas:'front-left-name_front-right-name'_'front-left_front-right'_'back-left-name_back-right-name'_'back-left_back-right']">
      {PAIRS.map((pair, n) =>
        pair.map((corner) => {
          const away = n !== (side ?? 0) && "max-lg:hidden";
          const [name, picture] = AREAS[corner];
          return (
            <Fragment key={corner}>
              <Title
                corner={corner}
                className={cn("px-4 sm:px-0 lg:px-7", name, away)}
              />
              <div
                data-corner={corner}
                className={cn(
                  picture,
                  away,
                  side !== null &&
                    (side
                      ? "max-lg:animate-photo-next"
                      : "max-lg:animate-photo-prev"),
                )}
              >
                <CornerView
                  view={views[corner]}
                  marks={marks}
                  acting={{
                    ...acting,
                    named: names.filter(
                      (z) => z !== null && isNear(views[corner], z),
                    ) as string[],
                  }}
                />
              </div>
            </Fragment>
          );
        }),
      )}
      <div className="my-3 flex items-center justify-between gap-3 px-4 [grid-area:swap] sm:px-0 lg:hidden noscript:hidden">
        {faded && (
          <p className="text-app-meta leading-tight text-balance text-ink-muted sm:text-app-label">
            Las partes apagadas se marcan en «Ver el otro lado».
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={!live}
          onClick={swap}
          className="ml-auto"
        >
          <ArrowsLeftRight aria-hidden="true" weight="bold" />
          Ver el otro lado
        </Button>
      </div>
      <p role="status" className="sr-only">
        {told &&
          !four &&
          PAIRS[side ?? 0].map((corner) => `${TITLES[corner]}.`).join(" ")}
      </p>
      {live &&
        zones.map((zone) => {
          const home = homeOf(zone);
          return (
            <PartButton
              key={zone}
              zone={zone}
              marks={marks}
              pick={pick}
              style={{
                gridArea: four
                  ? home.replace("_", "-")
                  : home.startsWith("front")
                    ? "first"
                    : "second",
                ...placed(views[home], views[home].zones[zone].at ?? [0, 0]),
              }}
              onFocused={setFocused}
            />
          );
        })}
    </div>
  );
}

/** A vehicle's four views as its drawing. */
export const corners = ({ default: views }: { default: Views }) =>
  function CornersDrawing(props: DrawingProps) {
    return <Chosen views={views} {...props} />;
  };

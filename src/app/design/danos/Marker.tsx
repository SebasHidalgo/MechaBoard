"use client";

import { ArrowsLeftRight, Trash, X } from "@phosphor-icons/react/dist/ssr";
import { Dialog } from "radix-ui";
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import { OptionButton, OptionTiles } from "@/components/ui/option-tiles";
import {
  DAMAGE_KINDS,
  type DamageKind,
  DRAWINGS,
  kindLabel,
  zoneLabel,
} from "@/lib/damage";
import { cn } from "@/lib/utils";
import { CarView, type Marked, placed } from "./CarView";
import { VIEWS } from "./views";

const ZONES: readonly string[] = DRAWINGS.car;
// The two pairs «Ver el otro lado» swaps: between them, every part is near once or more.
const PAIRS = [
  [
    ["El frente y el lado izquierdo", VIEWS.front_left],
    ["Atrás y el lado derecho", VIEWS.back_right],
  ],
  [
    ["El frente y el lado derecho", VIEWS.front_right],
    ["Atrás y el lado izquierdo", VIEWS.back_left],
  ],
] as const;
type Pair = (typeof PAIRS)[number];
const AREAS = ["first", "second"] as const;
const near = (pair: Pair, zone: string) =>
  pair.findIndex(([, { zones }]) => zones[zone] && !zones[zone].far);
/** The view of a pair a part is told about in: where it is near or, if nowhere, where it is seen at all. */
const homeOf = (pair: Pair, zone: string) =>
  near(pair, zone) < 0
    ? pair.findIndex(([, { zones }]) => zones[zone]?.tag)
    : near(pair, zone);

// What a part takes in, where its name alone leaves a doubt.
const HOLDS: Record<string, string> = {
  front: "Con los faros, la parrilla y el búmper.",
  trunk: "La tapa completa, por arriba y por atrás.",
  rear: "Con los stops y el búmper.",
};

const WIDE = "(min-width: 40rem)";
const widened = (heard: () => void) => {
  const media = matchMedia(WIDE);
  media.addEventListener("change", heard);
  return () => media.removeEventListener("change", heard);
};

export function Marker() {
  const [kinds, setKinds] = useState<Record<string, DamageKind>>({});
  const [active, setActive] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  // Null until the first swap: the page's first picture does not slide in.
  const [side, setSide] = useState<0 | 1 | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const picture = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const id = useId();
  const wide = useSyncExternalStore(
    widened,
    () => matchMedia(WIDE).matches,
    () => false,
  );
  const marked: Marked = useMemo(
    () =>
      new Map(
        ZONES.filter((z) => kinds[z]).map((z, i) => [
          z,
          { number: i + 1, kind: kinds[z] },
        ]),
      ),
    [kinds],
  );
  const pair = PAIRS[side ?? 0];
  const swap = () => {
    setHovered(null);
    setSide(side ? 0 : 1);
  };
  const toZone = (z: string) =>
    buttons.current.get(z)?.focus({ preventScroll: true });
  const open = (z: string) => {
    // From the list or the keyboard, a part that is far here opens on the side where it is near.
    if (near(pair, z) < 0) swap();
    setPressed(null);
    setActive(z);
    toZone(z);
  };
  const setKind = (z: string, kind: DamageKind | null) =>
    setKinds((was) => {
      const now = { ...was };
      if (kind) now[z] = kind;
      else delete now[z];
      return now;
    });
  // Under a phone's sheet, the part being marked and its name stay in sight above it.
  const showOver = (z: string) => {
    const part = picture.current
      ?.querySelector(`[data-zone="${z}"]`)
      ?.getBoundingClientRect();
    if (!part || !sheet.current) return;
    const room = innerHeight - sheet.current.offsetHeight;
    const [above, below] = [part.top - 56, part.bottom + 16 - room];
    const by = below > 0 ? Math.min(below, above) : Math.min(0, above);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (by) scrollBy({ top: by, behavior: calm ? "auto" : "smooth" });
  };
  const named = [...new Set([active, focused ?? hovered])].filter(
    (z) => z !== null,
  );
  const editor = active && (
    <Editor
      key={active}
      zone={active}
      kind={marked.get(active)?.kind}
      sheet={!wide}
      onKind={(kind) => setKind(active, kind)}
      onDone={() => {
        setActive(null);
        if (wide) toZone(active);
      }}
    />
  );
  return (
    <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_17rem] sm:items-start lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
      <div
        ref={picture}
        className="relative -mx-4 grid grid-cols-[minmax(0,1fr)] gap-y-1 overflow-x-clip [grid-template-areas:'first-name'_'first'_'swap'_'second-name'_'second'] sm:mx-auto sm:w-full sm:max-w-[33rem]"
      >
        {pair.map(([title, view], i) => (
          <Fragment key={AREAS[i]}>
            <p
              className="px-4 text-app-label font-bold sm:px-0"
              style={{ gridArea: `${AREAS[i]}-name` }}
            >
              {title}
            </p>
            <div
              key={title}
              style={{ gridArea: AREAS[i] }}
              className={cn(
                side !== null &&
                  (side ? "animate-photo-next" : "animate-photo-prev"),
              )}
            >
              <CarView
                view={view}
                marked={marked}
                lit={[active, pressed]}
                focused={focused}
                hovered={hovered}
                named={named.filter((z) =>
                  near(pair, z) < 0
                    ? homeOf(pair, z) === i
                    : view.zones[z] && !view.zones[z].far,
                )}
                onZone={open}
                onPress={setPressed}
                onHover={setHovered}
              />
            </div>
            {i === 0 && (
              <div className="my-3 flex items-center justify-between gap-3 px-4 [grid-area:swap] sm:px-0">
                <p className="text-app-meta leading-tight text-balance text-ink-muted sm:text-app-label">
                  Las partes apagadas se marcan en «Ver el otro lado».
                </p>
                <Button type="button" variant="outline" onClick={swap}>
                  <ArrowsLeftRight aria-hidden="true" weight="bold" />
                  Ver el otro lado
                </Button>
              </div>
            )}
          </Fragment>
        ))}
        <p role="status" className="sr-only">
          {side !== null && `${pair[0][0]}. ${pair[1][0]}.`}
        </p>
        {ZONES.map((z) => {
          const home = homeOf(pair, z);
          const view = pair[home][1];
          const mark = marked.get(z);
          return (
            <button
              key={z}
              ref={(el) => {
                if (el) buttons.current.set(z, el);
                else buttons.current.delete(z);
              }}
              type="button"
              data-button={z}
              style={{
                gridArea: AREAS[home],
                ...placed(view, view.zones[z].top),
              }}
              // A tap leaves no ring: only the keyboard's focus is drawn.
              onFocus={(e) =>
                e.currentTarget.matches(":focus-visible") && setFocused(z)
              }
              onBlur={() => setFocused(null)}
              onClick={() => open(z)}
              className="pointer-events-none sr-only scroll-my-32"
            >
              {zoneLabel(z)}
              {mark && `: ${kindLabel(mark.kind).toLowerCase()}`}
            </button>
          );
        })}
      </div>
      <div className="grid gap-5">
        {!active && (
          <p className="rounded-control border-2 border-dashed border-border-field px-4 py-5 text-ink-muted max-sm:hidden">
            Al tocar una parte, aquí elige qué daño tiene.
          </p>
        )}
        {wide
          ? editor
          : active && (
              <Dialog.Root open onOpenChange={(o) => !o && setActive(null)}>
                <Dialog.Portal>
                  {/* Clear: the part being marked is looked at while its damage is chosen. */}
                  <Dialog.Overlay className="fixed inset-0 z-popover" />
                  <Dialog.Content
                    ref={sheet}
                    aria-describedby={undefined}
                    onOpenAutoFocus={() => showOver(active)}
                    // Another part tapped over the sheet opens in its place; anywhere else closes it.
                    onPointerDownOutside={(e) => {
                      const { clientX, clientY } = e.detail.originalEvent;
                      const next = document
                        .elementsFromPoint(clientX, clientY)
                        .find((el) => el.matches("[data-zone]"))
                        ?.getAttribute("data-zone");
                      if (!next) return;
                      e.preventDefault();
                      open(next);
                      requestAnimationFrame(() => showOver(next));
                    }}
                    className="surface-app fixed inset-x-0 bottom-0 z-popover max-h-[calc(100svh-2rem)] w-full overflow-y-auto rounded-t-panel border-2 border-border-strong bg-surface-paper px-5 pt-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-lifted outline-none data-[state=open]:animate-sheet-in"
                  >
                    {editor}
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            )}
        <section aria-labelledby={id} className="grid gap-2">
          <h2 id={id} className="text-app-label font-bold">
            Marcados{marked.size > 0 && ` (${marked.size})`}
          </h2>
          {marked.size ? (
            <ul className="divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
              {[...marked].map(([z, { number, kind }]) => (
                <li key={z} className="flex items-stretch">
                  <button
                    type="button"
                    onClick={() => open(z)}
                    aria-label={`Cambiar ${zoneLabel(z)}: ${kindLabel(kind).toLowerCase()}`}
                    className="flex min-h-tap-lg min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-surface-paper focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-7 shrink-0 place-items-center rounded-pill bg-danger numeric text-app-label font-bold text-danger-ink"
                    >
                      {number}
                    </span>
                    <span className="grid min-w-0 gap-0.5">
                      <span className="leading-tight font-bold">
                        {zoneLabel(z)}
                      </span>
                      <span className="text-app-label text-ink-muted">
                        {kindLabel(kind)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKind(z, null);
                      toZone(z);
                    }}
                    aria-label={`Quitar: ${zoneLabel(z)}`}
                    className="grid w-tap-lg shrink-0 cursor-pointer place-items-center border-l-2 border-border-subtle text-ink-muted hover:bg-surface-paper hover:text-danger focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken"
                  >
                    <X aria-hidden="true" weight="bold" className="size-5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-muted">Ninguno todavía.</p>
          )}
        </section>
      </div>
    </div>
  );
}

// A zone's kind: a sheet's content on a phone, a panel beside the drawing from a tablet, as in step 5.
function Editor({
  zone,
  kind,
  sheet,
  onKind,
  onDone,
}: {
  zone: string;
  kind: DamageKind | undefined;
  sheet: boolean;
  onKind: (kind: DamageKind | null) => void;
  onDone: () => void;
}) {
  const Title = sheet ? Dialog.Title : "h2";
  const kinds = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sheet)
      (
        kinds.current?.querySelector<HTMLElement>("[aria-pressed=true]") ??
        kinds.current?.querySelector("button")
      )?.focus({ preventScroll: true });
  }, [sheet]);
  return (
    <div
      className={cn(
        "grid gap-4",
        !sheet &&
          "rounded-control border-2 border-border-strong bg-surface-raised p-4",
      )}
    >
      <div className="grid gap-1">
        <Title className="font-display text-app-heading font-extrabold text-balance">
          {zoneLabel(zone)}
        </Title>
        {HOLDS[zone] && (
          <p className="text-app-label text-ink-muted">{HOLDS[zone]}</p>
        )}
      </div>
      <OptionTiles ref={kinds} role="group" aria-label="Tipo de daño">
        {DAMAGE_KINDS.map((k) => (
          <OptionButton
            key={k.id}
            pressed={kind === k.id}
            onClick={() => onKind(k.id)}
          >
            {k.label}
          </OptionButton>
        ))}
      </OptionTiles>
      <div className="flex flex-wrap justify-end gap-2 border-t-2 border-border-subtle pt-4">
        {kind && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onKind(null);
              kinds.current?.querySelector("button")?.focus();
            }}
            className="mr-auto"
          >
            <Trash aria-hidden="true" weight="bold" />
            Quitar
          </Button>
        )}
        <Button type="button" variant="ink" onClick={onDone}>
          Listo
        </Button>
      </div>
    </div>
  );
}

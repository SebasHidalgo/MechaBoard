"use client";

import { Trash, X } from "@phosphor-icons/react/dist/ssr";
import { Dialog } from "radix-ui";
import {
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
import type { View } from "./types";
import { ANGLED, SEPARATE, UNFOLDED } from "./views";

const ZONES: readonly string[] = DRAWINGS.car;
const WIDE = "(min-width: 40rem)";
const widened = (heard: () => void) => {
  const media = matchMedia(WIDE);
  media.addEventListener("change", heard);
  return () => media.removeEventListener("change", heard);
};

/** What the three share: the marks of one style, its open zone, and the buttons the keyboard uses. */
function useMarking() {
  const [kinds, setKinds] = useState<Record<string, DamageKind>>({});
  const [active, setActive] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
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
  const toZone = (z: string) =>
    buttons.current.get(z)?.focus({ preventScroll: true });
  return {
    marked,
    active,
    focused,
    hovered,
    buttons,
    setFocused,
    toZone,
    onHover: setHovered,
    onZone: (z: string) => {
      setActive(z);
      toZone(z);
    },
    close: () => setActive(null),
    setKind: (z: string, kind: DamageKind | null) =>
      setKinds((was) => {
        const now = { ...was };
        if (kind) now[z] = kind;
        else delete now[z];
        return now;
      }),
  };
}
type Marking = ReturnType<typeof useMarking>;

/** Each zone as a real button with its name, over its place in the picture. */
function ZoneButtons({
  marking,
  zones,
  view,
}: {
  marking: Marking;
  zones: readonly string[];
  view: View;
}) {
  const { buttons, marked } = marking;
  return zones.map((z) => {
    const mark = marked.get(z);
    return (
      <button
        key={z}
        ref={(el) => {
          if (el) buttons.current.set(z, el);
          return () => {
            if (buttons.current.get(z) === el) buttons.current.delete(z);
          };
        }}
        type="button"
        data-button={z}
        style={placed(view, view.spots[z].at)}
        onFocus={(e) =>
          e.currentTarget.matches(":focus-visible") && marking.setFocused(z)
        }
        onBlur={() => marking.setFocused(null)}
        onClick={() => marking.onZone(z)}
        className="pointer-events-none sr-only"
      >
        {zoneLabel(z)}
        {mark && `: ${kindLabel(mark.kind).toLowerCase()}`}
      </button>
    );
  });
}

function Unfolded({ marking }: { marking: Marking }) {
  return (
    <div className="relative mx-auto max-w-[28rem]">
      <CarView view={UNFOLDED} {...marking} />
      <ZoneButtons marking={marking} zones={ZONES} view={UNFOLDED} />
    </div>
  );
}

// The order of a walk round the car, then its top.
const WALK = [
  ["front", "Frente"],
  ["left", "Izquierda"],
  ["back", "Atrás"],
  ["right", "Derecha"],
  ["top", "Arriba"],
] as const;
const zonesOf = (view: View) => ZONES.filter((z) => view.spots[z]);

function Separate({ marking }: { marking: Marking }) {
  const [at, setAt] = useState(0);
  const id = useId();
  const strip = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  // The view a tab is sliding to: those it passes on the way are not stops.
  const going = useRef<number | null>(null);
  const show = (i: number) => {
    const el = strip.current;
    if (!el || i === at) return;
    going.current = i;
    setAt(i);
    el.scrollTo({ left: i * el.clientWidth });
  };
  const { active } = marking;
  // A part opened from the list slides to the view it is seen in; the slide itself moves the tab.
  const shown = useRef(at);
  useEffect(() => {
    shown.current = at;
  }, [at]);
  useEffect(() => {
    const el = strip.current;
    const here = SEPARATE[WALK[shown.current][0]];
    if (!el || !active || here.spots[active] || here.also[active]) return;
    const home = WALK.findIndex(([n]) => SEPARATE[n].spots[active]);
    el.scrollTo({ left: home * el.clientWidth });
  }, [active]);
  const move = (e: React.KeyboardEvent) => {
    const to = {
      ArrowRight: (at + 1) % WALK.length,
      ArrowLeft: (at + WALK.length - 1) % WALK.length,
      Home: 0,
      End: WALK.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(to);
    tabs.current[to]?.focus();
  };
  return (
    <div className="mx-auto max-w-[44rem]">
      <div
        role="tablist"
        aria-label="Vistas del carro"
        onKeyDown={move}
        className="grid grid-cols-5 border-b-2 border-border-strong"
      >
        {WALK.map(([name, label], i) => {
          const count = zonesOf(SEPARATE[name]).filter((z) =>
            marking.marked.has(z),
          ).length;
          return (
            <button
              key={name}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-t${i}`}
              aria-selected={i === at}
              aria-controls={`${id}-v${i}`}
              tabIndex={i === at ? 0 : -1}
              onClick={() => show(i)}
              className={cn(
                "relative flex min-h-tap-lg cursor-pointer items-center justify-center border-b-4 text-app-meta font-bold focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus sm:text-app-label",
                i === at
                  ? "border-accent text-ink"
                  : "border-transparent text-ink-muted hover:text-ink active:bg-surface-sunken",
              )}
            >
              {label}
              {count > 0 && (
                <span className="absolute top-1 right-1 grid size-4.5 place-items-center rounded-pill bg-danger numeric text-app-meta leading-none text-danger-ink">
                  <span className="sr-only">, </span>
                  {count}
                  <span className="sr-only">
                    {count === 1 ? " marcado" : " marcados"}
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div
        ref={strip}
        onPointerDown={() => (going.current = null)}
        onScroll={({ currentTarget: el }) => {
          const now = el.scrollLeft / el.clientWidth;
          if (going.current !== null) {
            if (Math.abs(now - going.current) < 0.02) going.current = null;
            return;
          }
          if (Math.abs(now - Math.round(now)) < 0.3) setAt(Math.round(now));
        }}
        className="flex snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto overscroll-x-contain scroll-smooth"
      >
        {WALK.map(([name], i) => (
          <div
            key={name}
            role="tabpanel"
            id={`${id}-v${i}`}
            aria-labelledby={`${id}-t${i}`}
            className="relative w-full shrink-0 snap-center snap-always"
          >
            <CarView view={SEPARATE[name]} {...marking} />
            {i === at && (
              <ZoneButtons
                marking={marking}
                zones={zonesOf(SEPARATE[name])}
                view={SEPARATE[name]}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Angled({ marking }: { marking: Marking }) {
  const views = [
    ["El frente y el lado izquierdo", ANGLED.front],
    ["Atrás y el lado derecho", ANGLED.back],
  ] as const;
  const of = (z: string) => (ANGLED.front.spots[z] ? 0 : 1);
  return (
    <div className="mx-auto grid max-w-[38rem] gap-4">
      {views.map(([title, view], i) => (
        <figure key={title} className="grid gap-1">
          <figcaption className="px-4 text-app-meta font-semibold text-ink-muted sm:px-0">
            {title}
          </figcaption>
          <div className="relative" style={{ order: 1 }}>
            <CarView view={view} {...marking} />
            {i === 0 &&
              ZONES.map((z) => (
                <ZoneButtons
                  key={z}
                  marking={marking}
                  zones={[z]}
                  view={views[of(z)][1]}
                />
              ))}
          </div>
        </figure>
      ))}
    </div>
  );
}

const STYLES = { a: Unfolded, b: Separate, c: Angled };

export function Style({ which }: { which: keyof typeof STYLES }) {
  const marking = useMarking();
  const { active, focused, marked } = marking;
  const Picture = STYLES[which];
  const id = useId();
  const wide = useSyncExternalStore(
    widened,
    () => matchMedia(WIDE).matches,
    () => false,
  );
  const editor = active && (
    <Editor
      key={active}
      zone={active}
      kind={marked.get(active)?.kind}
      sheet={!wide}
      onKind={(kind) => marking.setKind(active, kind)}
      onDone={() => {
        marking.close();
        if (wide) marking.toZone(active);
      }}
    />
  );
  return (
    <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_17rem] sm:items-start lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
      <div className="min-w-0">
        <div data-style={which} className="-mx-4 sm:mx-0">
          <Picture marking={marking} />
        </div>
        <p
          aria-hidden="true"
          className="min-h-6 text-center text-app-label font-bold"
        >
          {focused && zoneLabel(focused)}
        </p>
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
              <Dialog.Root open onOpenChange={(o) => !o && marking.close()}>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-popover bg-surface-inverse/60 data-[state=open]:animate-fade-in" />
                  <Dialog.Content
                    aria-describedby={undefined}
                    className="surface-app fixed inset-x-0 bottom-0 z-popover max-h-[calc(100svh-2rem)] w-full overflow-y-auto rounded-t-panel border-2 border-border-strong bg-surface-paper px-5 pt-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-lifted outline-none data-[state=open]:animate-sheet-in"
                  >
                    {editor}
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            )}
        <section aria-labelledby={id} className="grid gap-2">
          <h3 id={id} className="text-app-label font-bold">
            Marcados{marked.size > 0 && ` (${marked.size})`}
          </h3>
          {marked.size ? (
            <ul className="divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
              {[...marked].map(([z, { number, kind }]) => (
                <li key={z} className="flex items-stretch">
                  <button
                    type="button"
                    onClick={() => marking.onZone(z)}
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
                      marking.setKind(z, null);
                      marking.toZone(z);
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
  const Title = sheet ? Dialog.Title : "h3";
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
      <Title className="font-display text-app-heading font-extrabold text-balance">
        {zoneLabel(zone)}
      </Title>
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

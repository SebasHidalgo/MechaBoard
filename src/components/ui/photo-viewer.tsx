"use client";

import {
  CaretLeft,
  CaretRight,
  CircleNotch,
  X,
} from "@phosphor-icons/react/dist/ssr";
import { Dialog } from "radix-ui";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

// A reception's photos, large, over the page (docs/design-system.md, "Photo viewer"); without scripts each link opens its photo, as before.

type ViewedPhoto = {
  id: string;
  name: string;
  thumb: string | null;
  // The full photo, loaded only when it is viewed.
  href: string;
};

const Opener = createContext<
  ((id: string, from: HTMLElement) => boolean) | null
>(null);
// Far enough to be a swipe, not a shaky tap.
const SWIPE = 48;

/** A thumbnail that opens the viewer; a plain link to the photo before the scripts and with a modifier key. */
export function PhotoLink({
  id,
  href,
  label,
  className,
  children,
}: {
  id: string;
  href: string;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  const open = useContext(Opener);
  const live = useHydrated();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      data-photo={id}
      aria-label={label}
      aria-haspopup={live && open ? "dialog" : undefined}
      className={className}
      onClick={(e) => {
        if (!open || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey)
          return;
        if (open(id, e.currentTarget)) e.preventDefault();
      }}
    >
      {children}
    </a>
  );
}

// Whether a point falls on the picture an object-contain image draws, not the space around it.
function onPicture(img: HTMLImageElement | null, x: number, y: number) {
  if (!img?.naturalWidth) return false;
  const r = img.getBoundingClientRect();
  const scale = Math.min(
    r.width / img.naturalWidth,
    r.height / img.naturalHeight,
  );
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  const left = r.left + (r.width - w) / 2;
  const top = r.top + (r.height - h) / 2;
  return x >= left && x <= left + w && y >= top && y <= top + h;
}

const control =
  "grid size-tap-lg shrink-0 cursor-pointer place-items-center rounded-pill border-2 border-ink-inverse/40 bg-surface-inverse text-ink-inverse hover:bg-surface-inverse-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus aria-disabled:cursor-not-allowed aria-disabled:opacity-40";

/** Opens its photos one at a time: an X, a tap beside the photo or Esc closes it; arrows, the keyboard and a swipe move between them. */
export function PhotoViewer({
  photos,
  children,
}: {
  photos: ViewedPhoto[];
  children: React.ReactNode;
}) {
  const [shownId, setShownId] = useState<string | null>(null);
  // Closed, the last photo stays drawn while it fades out.
  const [isOpen, setIsOpen] = useState(false);
  // Which way the last move went, for its slide; 0 as it opens.
  const [way, setWay] = useState<-1 | 0 | 1>(0);
  // The photos whose full file has arrived, or could not, since the viewer opened.
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const full = useRef<HTMLImageElement>(null);
  const thumb = useRef<HTMLImageElement>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  // The thumbnail it opened from and its list: a damage's photo has two (step 5's and step 7's).
  const opener = useRef<{ link: HTMLElement; list: Element | null } | null>(
    null,
  );

  // A photo taken out meanwhile closes it.
  const at = photos.findIndex((p) => p.id === shownId);
  const view = at >= 0 ? photos[at] : null;
  // The photos now and where the last one shown stood, for the focus once it closes.
  const latest = useRef({ photos, at });
  useEffect(() => {
    latest.current = { photos, at: at >= 0 ? at : latest.current.at };
  });
  const open = (id: string, from: HTMLElement) => {
    if (!photos.some((p) => p.id === id)) return false;
    opener.current = { link: from, list: from.closest("ul, ol") };
    setWay(0);
    setLoaded(new Set());
    setFailed(new Set());
    setShownId(id);
    setIsOpen(true);
    return true;
  };
  const move = (by: -1 | 1) => {
    const next = photos[at + by];
    if (!next) return;
    setWay(by);
    setShownId(next.id);
  };
  const close = () => setIsOpen(false);
  const add = (to: ReadonlySet<string>, id: string) => new Set(to).add(id);
  // The photo shown and those on either side: theirs start loading now, so a move shows them sharp sooner (F2-I3).
  const near = [at - 1, at, at + 1].flatMap((i) => photos[i] ?? []);

  return (
    <Opener.Provider value={open}>
      {children}
      <Dialog.Root
        open={isOpen && view !== null}
        onOpenChange={(o) => !o && close()}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-popover bg-surface-inverse data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in motion-reduce:animate-none" />
          {view && (
            <Dialog.Content
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") move(-1);
                else if (e.key === "ArrowRight") move(1);
              }}
              onCloseAutoFocus={(e) => {
                // Back to the last photo's thumbnail, in the list it opened from; one taken out meanwhile, the one now in its place.
                const now = latest.current.photos;
                const id = now.some((p) => p.id === view.id)
                  ? view.id
                  : now[Math.min(latest.current.at, now.length - 1)]?.id;
                if (!id) return;
                const from = opener.current;
                const shown = `a[data-photo="${CSS.escape(id)}"]`;
                const link =
                  from?.link.isConnected && from.link.dataset.photo === id
                    ? from.link
                    : from?.list?.isConnected
                      ? (from.list.querySelector<HTMLElement>(shown) ??
                        document.querySelector<HTMLElement>(shown))
                      : document.querySelector<HTMLElement>(shown);
                if (!link) return;
                e.preventDefault();
                link.focus();
              }}
              className="group fixed inset-0 z-popover grid grid-rows-[auto_minmax(0,1fr)_auto] text-ink-inverse outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in motion-reduce:animate-none"
            >
              <div className="flex items-center gap-3 px-gut pt-[max(0.75rem,env(safe-area-inset-top))] pb-app-sm">
                <Dialog.Title className="min-w-0 flex-1 truncate text-app-body font-bold">
                  {view.name}
                </Dialog.Title>
                {photos.length > 1 && (
                  <p className="numeric text-app-label font-semibold opacity-80">
                    {at + 1} de {photos.length}
                  </p>
                )}
                <Dialog.Close
                  aria-label="Cerrar la foto"
                  className={cn(control, "size-tap")}
                >
                  <X aria-hidden="true" weight="bold" className="size-5" />
                </Dialog.Close>
              </div>
              <Dialog.Description className="sr-only">
                {photos.length > 1
                  ? `Foto ${at + 1} de ${photos.length}. Use las flechas o deslice para ver las otras.`
                  : "La foto, en grande."}
              </Dialog.Description>
              {/* Said when it moves; the title says the first one. */}
              <p aria-live="polite" className="sr-only">
                {way !== 0 &&
                  `${view.name}, foto ${at + 1} de ${photos.length}`}
              </p>
              <div
                className="relative grid min-h-0 touch-pan-y grid-cols-1 items-center gap-3 px-gut select-none sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:pb-app-xl"
                onPointerDown={(e) => {
                  press.current = { x: e.clientX, y: e.clientY };
                  swiped.current = false;
                }}
                onPointerCancel={() => (press.current = null)}
                onPointerUp={(e) => {
                  const from = press.current;
                  press.current = null;
                  if (!from) return;
                  const dx = e.clientX - from.x;
                  if (
                    Math.abs(dx) < SWIPE ||
                    Math.abs(dx) < Math.abs(e.clientY - from.y)
                  )
                    return;
                  swiped.current = true;
                  move(dx < 0 ? 1 : -1);
                }}
                onClick={(e) => {
                  if (swiped.current) {
                    swiped.current = false;
                    return;
                  }
                  if ((e.target as HTMLElement).closest("button")) return;
                  const img = full.current?.naturalWidth
                    ? full.current
                    : thumb.current;
                  if (!onPicture(img, e.clientX, e.clientY)) close();
                }}
              >
                {photos.length > 1 && (
                  <button
                    type="button"
                    aria-label="Foto anterior"
                    aria-disabled={at === 0 || undefined}
                    className={cn(control, "hidden sm:grid")}
                    onClick={() => move(-1)}
                  >
                    <CaretLeft
                      aria-hidden="true"
                      weight="bold"
                      className="size-6"
                    />
                  </button>
                )}
                {/* The middle column, with arrows or without: its photos are laid over each other, so they give it no width. */}
                <div className="relative h-full min-h-0 w-full sm:col-start-2">
                  {near.map((p) => {
                    const shown = p.id === view.id;
                    const sharp = loaded.has(p.id);
                    return (
                      <figure
                        key={p.id}
                        aria-hidden={!shown || undefined}
                        data-shown={shown || undefined}
                        className={cn(
                          "absolute inset-0",
                          !shown
                            ? "invisible"
                            : cn(
                                "group-data-[state=closed]:animate-dialog-out motion-reduce:animate-none",
                                way === 1
                                  ? "animate-photo-next"
                                  : way === -1
                                    ? "animate-photo-prev"
                                    : "animate-dialog-in",
                              ),
                        )}
                      >
                        {p.thumb && (
                          // eslint-disable-next-line @next/next/no-img-element -- a short-lived link to a private file, never optimised
                          <img
                            ref={shown ? thumb : undefined}
                            src={p.thumb}
                            alt=""
                            draggable={false}
                            // Under the full photo until its fade is over: never a jump.
                            className={cn(
                              "absolute inset-0 size-full object-contain",
                              sharp &&
                                "invisible transition-[visibility] delay-(--duration-slow)",
                            )}
                          />
                        )}
                        {failed.has(p.id) ? (
                          <p className="absolute inset-0 grid place-items-center text-center font-semibold">
                            Esta foto no se pudo abrir. Cierre y vuelva a
                            intentarlo.
                          </p>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element -- a short-lived link to a private file, never optimised
                          <img
                            ref={shown ? full : undefined}
                            src={p.href}
                            alt={p.name}
                            onLoad={() => setLoaded((l) => add(l, p.id))}
                            onError={() => setFailed((f) => add(f, p.id))}
                            draggable={false}
                            className={cn(
                              "absolute inset-0 size-full object-contain transition-opacity duration-(--duration-slow) ease-standard motion-reduce:transition-none",
                              sharp ? "opacity-100" : "opacity-0",
                            )}
                          />
                        )}
                      </figure>
                    );
                  })}
                  {/* Quiet, and only once it takes a moment: the sharp photo is on its way. */}
                  {!loaded.has(view.id) && !failed.has(view.id) && (
                    <p
                      key={view.id}
                      aria-hidden="true"
                      data-loading-full
                      className="pointer-events-none absolute inset-x-0 bottom-3 flex animate-loading-in justify-center"
                    >
                      <span className="inline-flex items-center gap-1.5 rounded-pill border border-ink-inverse/25 bg-surface-inverse/80 px-3 py-1 text-app-meta font-semibold text-ink-inverse">
                        <CircleNotch
                          weight="bold"
                          className="size-3.5 animate-spin motion-reduce:animate-none"
                        />
                        Cargando la foto completa
                      </span>
                    </p>
                  )}
                </div>
                {photos.length > 1 && (
                  <button
                    type="button"
                    aria-label="Foto siguiente"
                    aria-disabled={at === photos.length - 1 || undefined}
                    className={cn(control, "hidden sm:grid")}
                    onClick={() => move(1)}
                  >
                    <CaretRight
                      aria-hidden="true"
                      weight="bold"
                      className="size-6"
                    />
                  </button>
                )}
              </div>
              {photos.length > 1 ? (
                <div className="flex justify-center gap-6 px-gut pt-app-sm pb-[max(1rem,env(safe-area-inset-bottom))] sm:hidden">
                  <button
                    type="button"
                    aria-label="Foto anterior"
                    aria-disabled={at === 0 || undefined}
                    className={control}
                    onClick={() => move(-1)}
                  >
                    <CaretLeft
                      aria-hidden="true"
                      weight="bold"
                      className="size-6"
                    />
                  </button>
                  <button
                    type="button"
                    aria-label="Foto siguiente"
                    aria-disabled={at === photos.length - 1 || undefined}
                    className={control}
                    onClick={() => move(1)}
                  >
                    <CaretRight
                      aria-hidden="true"
                      weight="bold"
                      className="size-6"
                    />
                  </button>
                </div>
              ) : (
                <div className="pb-[max(1rem,env(safe-area-inset-bottom))]" />
              )}
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </Opener.Provider>
  );
}

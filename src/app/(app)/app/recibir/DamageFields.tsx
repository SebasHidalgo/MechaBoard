"use client";

import { Trash, X } from "@phosphor-icons/react/dist/ssr";
import { Dialog, Popover } from "radix-ui";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useFormStatus } from "react-dom";
import { hearFields } from "./heard";
import { VehicleDrawing } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import {
  OptionButton,
  OptionCheckbox,
  OptionTiles,
} from "@/components/ui/option-tiles";
import {
  DAMAGE_NOTE_MAX,
  type DamageKind,
  damageFields,
  type Damages,
  damagesFrom,
  damagesShown,
  damagesText,
  type Drawing,
  DRAWINGS,
  fromCorners,
  isDamageField,
  kindField,
  kindLabel,
  kindsLabel,
  type Mark,
  NO_DAMAGE,
  noteField,
  offered,
  typedDamages,
  zoneHint,
  zoneLabel,
} from "@/lib/damage";
import { tapped } from "@/lib/last-input";
import { STEP_PROBLEM } from "@/lib/reception";
import { useHydrated } from "@/lib/use-hydrated";
import { useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import type { FieldErrors } from "@/shared/result";
import { NoneChoice } from "./NoneChoice";
import { write } from "./write";

// Step 5's fields (F2-G, DANOS3): each part's damages and its note, always in the form (the step without scripts); with scripts the drawing writes them.

type Typed = Record<string, string | undefined>;

const NAMED = "input[name]";
// The editor's own note: it writes the part's field, and is no field of the step itself (it names a form that is none).
const NOTE = "damageNote";
const NO_FORM = "ninguno";

// The step's fields under a node, as a form would send them.
function typedIn(root: ParentNode | null) {
  const typed: Record<string, string> = {};
  for (const f of root?.querySelectorAll<HTMLInputElement>(NAMED) ?? [])
    if (isDamageField(f.name) && (f.type !== "checkbox" || f.checked))
      typed[f.name] = f.value;
  return typed;
}

/** The marks a step's form holds now, as the step's value. */
export const damagesIn = (form: HTMLFormElement | null) =>
  damagesText(typedDamages(typedIn(form)));
/** Whether a part has a note and no damage yet: unsaved, and no mark. */
export function notedAlone(form: HTMLFormElement | null) {
  const typed = typedIn(form);
  const marked = typedDamages(typed)?.map((m) => noteField(m.zone)) ?? [];
  return Object.keys(typed).some(
    (name) =>
      name.startsWith(noteField("")) &&
      typed[name].trim() &&
      !marked.includes(name),
  );
}

/** Marks written into a step's fields: what was marked in a draft that went (F2-F3); the ones with a damage of before, which this one's parts no longer offer, stay out whole and come back in words. */
export function putDamages(form: HTMLFormElement | null, text: string) {
  const inputs = [
    ...(form?.querySelectorAll<HTMLInputElement>(NAMED) ?? []),
  ].filter((f) => isDamageField(f.name));
  const names = new Set(inputs.map((f) => f.name));
  const fits = (m: Mark) =>
    m.kinds.every((k) => names.has(kindField(m.zone, k)));
  const marks = damagesFrom(text);
  const kept = marks?.filter(fits) ?? [];
  const left = marks?.filter((m) => !fits(m)) ?? [];
  // All of them left out is a step to answer, never «Sin daños visibles».
  const fields = damageFields(
    left.length && !kept.length ? null : marks && kept,
  );
  for (const f of inputs) write(f, fields[f.name] ?? "");
  return left.length ? damagesShown(left) : "";
}

// From here the editor opens by the part; under it, it is a sheet.
const WIDE = "(min-width: 40rem)";
// What the pop-up takes beside a part, its gaps included.
const POPUP = 384;

const panel =
  "surface-app z-popover border-2 border-border-strong bg-surface-paper text-ink shadow-lifted outline-none";

// An open part: what its fields held, a note without its damage too, and where it stands for the pop-up.
type Open = {
  zone: string;
  was: { kinds: readonly DamageKind[]; note: string };
  anchor: { getBoundingClientRect: () => DOMRect };
  side: "right" | "bottom";
};

// A part as the drawing shows it now: where it was tapped or, from the list or the keyboard, the first view that has it.
function shapeOf(root: Element | null, zone: string, tapped?: Element) {
  const seen = (el: Element) => el.getClientRects().length > 0;
  const first = (within: Element | null | undefined) =>
    [...(within?.querySelectorAll(`svg [data-zone="${zone}"]`) ?? [])].find(
      seen,
    );
  if (!tapped?.isConnected || !seen(tapped)) return first(root);
  return tapped.matches("[data-room]")
    ? first(tapped.closest("svg")?.parentElement)
    : tapped;
}

// The step's buttons and a phone's tabs, where they are fixed at the screen's foot.
const FOOT = "[data-action-bar], [data-tab-bar]";
const footTop = () =>
  Math.min(
    innerHeight,
    ...[...document.querySelectorAll(FOOT)]
      .filter((el) => getComputedStyle(el).position === "fixed")
      .map((el) => el.getBoundingClientRect())
      .filter((box) => box.height > 0)
      .map((box) => box.top),
  );

/** The part being marked stays in sight: over a phone's sheet, with its name; by its pop-up, which follows it, over what is fixed at the foot. */
function show(shape: Element | undefined, sheet: Element | null) {
  if (!shape) return;
  const part = shape.getBoundingClientRect();
  const room = sheet ? innerHeight - sheet.clientHeight : footTop();
  // Under the top bar, and over a phone the room of the part's name.
  const [above, below] = [
    part.top - (sheet ? 120 : 80),
    part.bottom + 16 - room,
  ];
  const by = below > 0 ? Math.min(below, above) : Math.min(0, above);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (by) scrollBy({ top: by, behavior: calm ? "auto" : "smooth" });
}

export function DamageFields({
  drawing,
  saved,
  fields,
  errors,
}: {
  drawing: Drawing;
  // The marks as saved: a damage of before stays only where one has it.
  saved: Damages;
  // The step's fields as saved, or as a refused save sent them.
  fields: Typed;
  errors: FieldErrors;
}) {
  const live = useHydrated();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const wide = useMedia(WIDE);
  const root = useRef<HTMLDivElement>(null);
  const parts = DRAWINGS[drawing].map((zone) => ({
    zone,
    kinds: offered(drawing, zone, saved),
  }));
  const drawn = damagesText(
    typedDamages(
      Object.fromEntries(
        [
          ...parts.flatMap(({ zone, kinds }) => [
            ...kinds.map((kind) => kindField(zone, kind)),
            noteField(zone),
          ]),
          NO_DAMAGE,
        ].map((name) => [name, fields[name]]),
      ),
    ),
  );
  // The fields are the truth: a kept draft, a carried one and the browser's own memory write there.
  const heard = useCallback(
    (changed: () => void) => hearFields(root.current, changed),
    [],
  );
  const held = useSyncExternalStore(
    heard,
    () =>
      root.current ? damagesText(typedDamages(typedIn(root.current))) : drawn,
    () => drawn,
  );
  const value = damagesFrom(held);
  const marks = value ?? [];
  const none = value?.length === 0;
  const [open, setOpen] = useState<Open | null>(null);
  const zone = open?.zone ?? null;
  // «Sin daños visibles» checked closes an editor left open on a part with nothing marked yet; another type's drawing, one on a part it lacks.
  if (open && (none || !parts.some((p) => p.zone === open.zone))) setOpen(null);
  // The part whose editor closed, none while one is open: the focus goes back to it.
  const last = useRef<string | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const { pending } = useFormStatus();
  // The list opened before the scripts stays open with them, until the person closes it.
  const list = useRef<HTMLDetailsElement>(null);
  const [listed, setListed] = useState(false);
  useLayoutEffect(() => {
    if (list.current?.open) setListed(true);
  }, []);
  // A drawing that did not come opens it, and another type's folds it away.
  const [undrawn, setUndrawn] = useState<Drawing | null>(null);
  if (undrawn && undrawn !== drawing) {
    setUndrawn(null);
    setListed(false);
  }
  // A part's own problem is said in the list: each refusal opens it.
  const refused = parts.some(
    (p) => errors[kindField(p.zone)] || errors[noteField(p.zone)],
  );
  const [told, setTold] = useState(false);
  if (told !== (refused && !pending)) {
    setTold(!told);
    if (!told) setListed(true);
  }
  // Both chosen in the list before the scripts: the marks stay, and «Sin daños visibles» goes.
  useEffect(() => {
    if (marks.length)
      write(root.current?.querySelector(`[name="${NO_DAMAGE}"]`), "");
  }, [marks.length]);

  const field = (name: string) =>
    root.current?.querySelector(`[name="${name}"]`);
  // Read at the tap, from the fields: «Sin daños visibles» holds the drawing (F2-H3).
  const noneNow = () =>
    !!root.current?.querySelector(`[name="${NO_DAMAGE}"]:checked`);
  const setMark = (z: string, kinds: readonly DamageKind[], note = "") => {
    if (kinds.length) write(field(NO_DAMAGE), "");
    for (const kind of parts.find((p) => p.zone === z)?.kinds ?? [])
      write(field(kindField(z, kind)), kinds.includes(kind) ? "1" : "");
    write(field(noteField(z)), note);
  };
  const toPart = (z: string | null) =>
    root.current
      ?.querySelector<HTMLElement>(`[data-part="${z}"]`)
      ?.focus({ preventScroll: true });
  /** The editor goes, keeping what was chosen or, unless `kept`, giving the part back what it had. */
  const close = (kept: boolean) => {
    if (!open) return;
    if (!kept) setMark(open.zone, open.was.kinds, open.was.note);
    last.current = open.zone;
    setOpen(null);
  };
  const choose = (z: string, tapped?: Element) => {
    // A save on its way took the fields as they were: nothing is marked under it.
    if (pending || noneNow()) return;
    // The open part again: closed, with nothing of this visit kept.
    if (z === zone) return close(false);
    const anchor = {
      getBoundingClientRect: () =>
        shapeOf(root.current, z, tapped)?.getBoundingClientRect() ??
        new DOMRect(),
    };
    const { left, right } = anchor.getBoundingClientRect();
    const typed = typedIn(root.current);
    last.current = null;
    setOpen({
      zone: z,
      was: {
        kinds: typedDamages(typed)?.find((m) => m.zone === z)?.kinds ?? [],
        note: typed[noteField(z)] ?? "",
      },
      anchor,
      side: right + POPUP <= innerWidth || left >= POPUP ? "right" : "bottom",
    });
    toPart(z);
  };
  const back = (e: Event) => {
    e.preventDefault();
    const on = document.activeElement;
    // What a finger or a mouse pressed instead keeps it.
    if (last.current && (!tapped() || !on || on === document.body))
      toPart(last.current);
  };
  const now = marks.find((m) => m.zone === zone);
  const editor = open && (
    <Editor
      key={open.zone}
      zone={open.zone}
      hint={zoneHint(drawing, open.zone)}
      kinds={parts.find((p) => p.zone === open.zone)?.kinds ?? []}
      chosen={now?.kinds ?? []}
      noted={now ? (now.note ?? "") : open.was.note}
      sheet={!wide}
      problem={errors[NOTE]}
      onShown={() =>
        show(shapeOf(root.current, open.zone), wide ? null : sheet.current)
      }
      // Its note goes with its last damage: one alone would hold the step.
      onMark={(kinds, note) =>
        setMark(open.zone, kinds, kinds.length ? note : "")
      }
      onClose={close}
    />
  );

  // Seguir with nothing marked: the drawing and «Sin daños visibles» are marked a moment (docs/forms.md).
  const missing = !!errors[STEP_PROBLEM];
  const beside = !fromCorners(drawing);
  return (
    // Under an open sheet the page gets room to scroll: its last parts rise over it too.
    <div ref={root} className={cn("grid gap-6", open && !wide && "pb-[50svh]")}>
      {/* The drawing these fields are of: the server refuses another type's (saveStep). */}
      <input type="hidden" name="drawing" value={drawing} />
      <div
        data-step-missing={missing || undefined}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-6",
          beside &&
            "sm:grid-cols-[minmax(0,20.5rem)_minmax(0,1fr)] sm:items-start",
        )}
      >
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <p id={id("nota")} className="grid text-app-label text-ink-muted">
            <span
              className={cn("[grid-area:1/1]", !live && !none && "invisible")}
            >
              {none
                ? "Desmarque «Sin daños visibles» para marcar daños."
                : "Toque la parte del vehículo donde ve un daño."}
            </span>
            {!live && !none && (
              <span className="[grid-area:1/1]">
                Marque los daños en la lista, bajo el dibujo.
              </span>
            )}
          </p>
          {/* On a phone the drawing takes the screen's whole width, and from its corners its card's on a computer: room for a thumb on its small parts. */}
          <div
            data-drawing
            className={cn(
              "-mx-4 sm:mx-0",
              !beside && "lg:-mx-7",
              none && "cursor-not-allowed opacity-50",
            )}
          >
            <VehicleDrawing
              drawing={drawing}
              marks={marks}
              pick={{
                live,
                held: none,
                describedBy: id("nota"),
                active: zone,
                onZone: choose,
              }}
              onFailed={() => {
                setListed(true);
                setUndrawn(drawing);
              }}
            />
          </div>
          <div className="@container relative grid min-h-6">
            {/* The marks' fields: a list of the parts before the scripts, folded under the drawing so their arrival moves nothing (F2-J5). */}
            <details
              ref={list}
              hidden={live && !listed && !undrawn}
              open={
                live
                  ? listed
                  : refused ||
                    (missing &&
                      parts.some(({ zone, kinds }) =>
                        kinds.some((k) => fields[kindField(zone, k)]),
                      )) ||
                    undefined
              }
              onToggle={(e) => live && setListed(e.currentTarget.open)}
            >
              <summary className="absolute -top-2.5 left-1/2 flex min-h-tap w-max -translate-x-1/2 cursor-pointer items-center rounded-pill px-3 font-bold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus">
                Marcar en una lista
              </summary>
              <div className="grid gap-5 pt-10">
                <p className="text-app-label text-ink-muted">
                  Elija los daños de cada parte que tenga alguno, con una nota
                  si hace falta.
                </p>
                <div className="grid gap-3">
                  {parts.map(({ zone: z, kinds }) => {
                    const kindError = errors[kindField(z)];
                    const noteError = errors[noteField(z)];
                    const hint = zoneHint(drawing, z);
                    return (
                      <fieldset
                        key={z}
                        aria-describedby={
                          cn(
                            hint && id(`${z}-hint`),
                            kindError && id(`${z}-error`),
                          ) || undefined
                        }
                        className="grid min-w-0 gap-2 rounded-control border-2 border-border-strong bg-surface-paper p-3"
                      >
                        <legend className="sr-only">{zoneLabel(z)}</legend>
                        <p aria-hidden="true" className="font-bold">
                          {zoneLabel(z)}
                        </p>
                        {hint && (
                          <p
                            id={id(`${z}-hint`)}
                            className="-mt-1.5 text-app-label text-ink-muted"
                          >
                            {hint}
                          </p>
                        )}
                        <OptionTiles>
                          {kinds.map((kind) => {
                            const name = kindField(z, kind);
                            const checked = fields[name] === "1";
                            return (
                              <OptionCheckbox
                                key={kind}
                                label={kindLabel(kind)}
                                input={
                                  <input
                                    // A refused save resets the form: a checkbox goes back to what it was mounted with.
                                    key={String(checked)}
                                    type="checkbox"
                                    name={name}
                                    value="1"
                                    defaultChecked={checked}
                                    className="sr-only"
                                  />
                                }
                              />
                            );
                          })}
                        </OptionTiles>
                        {kindError && (
                          <FieldError id={id(`${z}-error`)}>
                            {kindError}
                          </FieldError>
                        )}
                        <Input
                          name={noteField(z)}
                          aria-label={`${zoneLabel(z)}: nota`}
                          placeholder="Nota (opcional)"
                          autoComplete="off"
                          maxLength={DAMAGE_NOTE_MAX}
                          defaultValue={fields[noteField(z)] ?? ""}
                          aria-invalid={noteError ? true : undefined}
                          aria-describedby={
                            noteError && id(`${noteField(z)}-error`)
                          }
                        />
                        {noteError && (
                          <FieldError id={id(`${noteField(z)}-error`)}>
                            {noteError}
                          </FieldError>
                        )}
                      </fieldset>
                    );
                  })}
                </div>
              </div>
            </details>
          </div>
        </div>
        <section aria-labelledby={id("marcados")} className="grid gap-2">
          <h3 id={id("marcados")} className="text-app-label font-bold">
            Marcados{marks.length > 0 && ` (${marks.length})`}
          </h3>
          {marks.length ? (
            <ul className="divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
              {marks.map((m, i) => (
                <li key={m.zone} className="flex items-stretch">
                  <button
                    type="button"
                    data-opens-part
                    disabled={!live}
                    // The open part's own row is a press outside it: it keeps what was chosen.
                    onClick={() =>
                      m.zone === zone ? close(true) : choose(m.zone)
                    }
                    aria-label={`Cambiar ${zoneLabel(m.zone)}: ${kindsLabel(m.kinds).toLowerCase()}`}
                    className="flex min-h-tap-lg min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-surface-paper focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-7 shrink-0 place-items-center rounded-pill bg-danger numeric text-app-label font-bold text-danger-ink"
                    >
                      {i + 1}
                    </span>
                    <span className="grid min-w-0 gap-0.5">
                      <span className="leading-tight font-bold">
                        {zoneLabel(m.zone)}
                      </span>
                      <span className="text-app-label text-ink-muted">
                        {kindsLabel(m.kinds)}
                        {m.note && ` · ${m.note}`}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!live}
                    onClick={() => {
                      setMark(m.zone, []);
                      // Its row goes: the focus stays in the step, on the part it was.
                      toPart(m.zone);
                    }}
                    aria-label={`Quitar: ${zoneLabel(m.zone)}`}
                    className="grid w-tap-lg shrink-0 cursor-pointer place-items-center border-l-2 border-border-subtle text-ink-muted hover:bg-surface-paper hover:text-danger focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken"
                  >
                    <X aria-hidden="true" weight="bold" className="size-5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-muted">
              {none ? "Ninguno: sin daños visibles." : "Ninguno todavía."}
            </p>
          )}
        </section>
      </div>
      {/* Gone with its part: left to Radix, a pop-up closed as it opens stays a moment, empty, over the drawing. */}
      {open &&
        (wide ? (
          <Popover.Root open onOpenChange={(o) => !o && close(true)}>
            <Popover.Anchor virtualRef={{ current: open.anchor }} />
            <Popover.Portal>
              <Popover.Content
                data-step-fields
                aria-label={zoneLabel(open.zone)}
                side={open.side}
                sideOffset={12}
                collisionPadding={16}
                // Followed as the drawing slides to its other side, or the tablet turns.
                updatePositionStrategy="always"
                onCloseAutoFocus={back}
                onEscapeKeyDown={(e) => {
                  e.preventDefault();
                  close(false);
                }}
                // A part, on the drawing or in its row, answers its own tap: another one opens, the open one closes.
                onInteractOutside={(e) =>
                  e.target instanceof Element &&
                  e.target.closest(
                    "[data-zone], [data-part], [data-opens-part]",
                  ) &&
                  e.preventDefault()
                }
                className={cn(
                  panel,
                  "max-h-(--radix-popover-content-available-height) w-[min(22rem,calc(100vw-2rem))] animate-pop-in overflow-y-auto rounded-panel p-4",
                )}
              >
                {editor}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          <Dialog.Root open onOpenChange={(o) => !o && close(true)}>
            <Dialog.Portal>
              {/* Clear: the part being marked is looked at while its damages are chosen. */}
              <Dialog.Overlay className="fixed inset-0 z-popover" />
              <Dialog.Content
                ref={sheet}
                data-step-fields
                aria-describedby={undefined}
                onCloseAutoFocus={back}
                onEscapeKeyDown={(e) => {
                  e.preventDefault();
                  close(false);
                }}
                // A part tapped over the sheet answers as on the drawing; anywhere else keeps what was chosen.
                onPointerDownOutside={(e) => {
                  const { clientX, clientY } = e.detail.originalEvent;
                  const shape = document
                    .elementsFromPoint(clientX, clientY)
                    .find((el) => el.matches("[data-zone]"));
                  const next = shape?.getAttribute("data-zone");
                  if (!shape || !next) return;
                  e.preventDefault();
                  choose(next, shape);
                }}
                className={cn(
                  panel,
                  "fixed inset-x-0 bottom-0 max-h-[calc(100svh-2rem)] w-full animate-sheet-in overflow-y-auto rounded-t-panel px-5 pt-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))]",
                )}
              >
                {editor}
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        ))}
      {/* One checkbox, with scripts and without: each side excludes the other, both ways (R8, F2-H3). */}
      <div className="sm:max-w-82">
        <NoneChoice
          name={NO_DAMAGE}
          label="Sin daños visibles"
          defaultChecked={fields[NO_DAMAGE] === "1"}
          held={marks.length > 0}
          heldNote="Para elegirlo, quite primero lo marcado."
          missing={missing}
          holds={() => !!typedDamages(typedIn(root.current))?.length}
        />
      </div>
    </div>
  );
}

// A part's damages and its note: a sheet's content on a phone, a pop-up's by the part from a tablet.
function Editor({
  zone,
  hint,
  kinds,
  chosen,
  noted,
  sheet,
  problem,
  onShown,
  onMark,
  onClose,
}: {
  zone: string;
  // What the part takes in, where its name alone leaves a doubt.
  hint: string | undefined;
  kinds: readonly DamageKind[];
  chosen: readonly DamageKind[];
  // Its note as the editor is drawn: again from a pop-up to a sheet, what was typed since.
  noted: string;
  sheet: boolean;
  // A paste that does not fit the note, said by the step's form.
  problem: string | undefined;
  // Once it is on the page, and again when the page's width changes.
  onShown: () => void;
  onMark: (kinds: DamageKind[], note?: string) => void;
  onClose: (kept: boolean) => void;
}) {
  const Title = sheet ? Dialog.Title : "h3";
  const uid = useId();
  const tiles = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLInputElement>(null);
  const marked = chosen.length > 0;
  // The keyboard goes straight to the damages: the other parts' buttons stand between.
  const shown = useEffectEvent(() => {
    (
      tiles.current?.querySelector<HTMLElement>("[aria-pressed=true]") ??
      tiles.current?.querySelector("button")
    )?.focus({ preventScroll: true });
    onShown();
  });
  useEffect(() => shown(), []);
  const turned = useEffectEvent(onShown);
  useEffect(() => {
    let width = innerWidth;
    const hear = () => {
      if (width === innerWidth) return;
      width = innerWidth;
      // Once the drawing is laid out for it.
      requestAnimationFrame(() => turned());
    };
    addEventListener("resize", hear);
    return () => removeEventListener("resize", hear);
  }, []);
  return (
    <div data-zone-editor className="grid gap-4">
      <div className="grid gap-1">
        <p className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
          Daño en
        </p>
        <Title className="font-display text-app-heading font-extrabold text-balance">
          {zoneLabel(zone)}
        </Title>
        {hint && <p className="text-app-label text-ink-muted">{hint}</p>}
      </div>
      <OptionTiles ref={tiles} role="group" aria-label="Daños">
        {kinds.map((kind) => (
          <OptionButton
            key={kind}
            pressed={chosen.includes(kind)}
            // The note waits in its field while no damage is chosen.
            onClick={() =>
              onMark(
                kinds.filter((k) => chosen.includes(k) !== (k === kind)),
                note.current?.value,
              )
            }
          >
            {kindLabel(kind)}
          </OptionButton>
        ))}
      </OptionTiles>
      {/* Drawn before a damage too, so choosing one moves nothing: the sheet keeps its height. */}
      <div className="grid gap-1.5">
        <label htmlFor={uid} className="text-app-label font-bold">
          Nota <span className="font-normal text-ink-muted">(opcional)</span>
        </label>
        <Input
          ref={note}
          id={uid}
          name={NOTE}
          form={NO_FORM}
          disabled={!marked}
          autoComplete="off"
          maxLength={DAMAGE_NOTE_MAX}
          defaultValue={noted}
          placeholder={
            marked ? "Ej.: abajo, cerca de la orilla" : "Elija primero el daño"
          }
          onChange={(e) => onMark([...chosen], e.currentTarget.value)}
          // Enter here is «Listo», never the step's «Seguir».
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onClose(true);
          }}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem && `${uid}-error`}
        />
        {problem && <FieldError id={`${uid}-error`}>{problem}</FieldError>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t-2 border-border-subtle pt-4">
        {marked && (
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => {
              if (note.current) note.current.value = "";
              onMark([]);
              // «Quitar» goes with the mark: the focus stays in the editor, on its first damage.
              tiles.current?.querySelector("button")?.focus();
            }}
            className="mr-auto px-4"
          >
            <Trash aria-hidden="true" weight="bold" />
            Quitar
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="md"
          onClick={() => onClose(false)}
          className="px-4"
        >
          Cancelar
        </Button>
        <Button
          type="button"
          variant="ink"
          size="md"
          onClick={() => onClose(true)}
        >
          Listo
        </Button>
      </div>
    </div>
  );
}

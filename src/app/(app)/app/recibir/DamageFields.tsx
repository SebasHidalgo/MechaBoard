"use client";

import { Trash, X } from "@phosphor-icons/react/dist/ssr";
import { Dialog } from "radix-ui";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useFormStatus } from "react-dom";
import { hearFields } from "./heard";
import {
  VehicleDrawing,
  zoneAt,
} from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { OptionButton, OptionTiles } from "@/components/ui/option-tiles";
import { Select } from "@/components/ui/select";
import {
  DAMAGE_KINDS,
  DAMAGE_NOTE_MAX,
  damageFields,
  damagesFrom,
  damagesText,
  type Drawing,
  DRAWINGS,
  isDamageField,
  kindField,
  kindLabel,
  type Mark,
  NO_DAMAGE,
  noteField,
  typedDamages,
  zoneLabel,
} from "@/lib/damage";
import { STEP_PROBLEM } from "@/lib/reception";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import type { FieldErrors } from "@/shared/result";
import { NoneChoice } from "./NoneChoice";
import { write } from "./write";

// Step 5's fields (F2-G): a kind and a note per zone, always in the form (the step without scripts); with scripts the drawing writes them.

type Typed = Record<string, string | undefined>;
type Field = HTMLInputElement | HTMLSelectElement;

const KINDS = DAMAGE_KINDS.map((k) => ({ value: k.id, label: k.label }));
const NAMED = "select[name], input[name]";
// The editor's own note: it writes the zone's field, and is no field of the step itself (it names a form that is none).
const NOTE = "damageNote";
const NO_FORM = "ninguno";

// The step's fields under a node, as a form would send them.
function typedIn(root: ParentNode | null) {
  const typed: Record<string, string> = {};
  for (const f of root?.querySelectorAll<Field>(NAMED) ?? [])
    if (
      isDamageField(f.name) &&
      (f.type !== "checkbox" || f.matches(":checked"))
    )
      typed[f.name] = f.value;
  return typed;
}

/** The marks a step's form holds now, as the step's value. */
export const damagesIn = (form: HTMLFormElement | null) =>
  damagesText(typedDamages(typedIn(form)));

/** Marks written into a step's fields: what was marked in a draft that went (F2-F3). */
export function putDamages(form: HTMLFormElement | null, text: string) {
  const fields = damageFields(damagesFrom(text));
  for (const f of form?.querySelectorAll<Field>(NAMED) ?? [])
    if (isDamageField(f.name)) write(f, fields[f.name] ?? "");
}

// From here the editor stands beside the drawing; under it, it is a sheet.
const WIDE = "(min-width: 40rem)";
const widened = (heard: () => void) => {
  const media = matchMedia(WIDE);
  media.addEventListener("change", heard);
  return () => media.removeEventListener("change", heard);
};

export function DamageFields({
  drawing,
  fields,
  errors,
}: {
  drawing: Drawing;
  // The step's fields as saved, or as a refused save sent them.
  fields: Typed;
  errors: FieldErrors;
}) {
  const live = useHydrated();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const wide = useSyncExternalStore(
    widened,
    () => matchMedia(WIDE).matches,
    () => false,
  );
  const root = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const zones: readonly string[] = DRAWINGS[drawing];
  const drawn = damagesText(
    typedDamages(
      Object.fromEntries(
        [...zones.flatMap((z) => [kindField(z), noteField(z)]), NO_DAMAGE].map(
          (name) => [name, fields[name]],
        ),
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
  const [zone, setZone] = useState<string | null>(null);
  // «Sin daños visibles» checked closes an editor left open on a part with nothing marked yet.
  if (none && zone) setZone(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const { pending } = useFormStatus();
  // The list opened before the scripts stays open with them, until it is closed.
  const list = useRef<HTMLDetailsElement>(null);
  const [listed, setListed] = useState(false);
  useLayoutEffect(() => {
    if (list.current?.open) setListed(true);
  }, []);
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
  const setKind = (z: string, kind: string) => {
    if (kind) write(field(NO_DAMAGE), "");
    write(field(kindField(z)), kind);
    if (!kind) write(field(noteField(z)), "");
  };
  const toZone = (z: string) =>
    buttons.current.get(z)?.focus({ preventScroll: true });
  const open = (z: string) => {
    // A save on its way took the fields as they were: nothing is marked under it.
    if (pending || noneNow()) return;
    setZone(z);
    toZone(z);
  };
  const editing = zone ? marks.find((m) => m.zone === zone) : undefined;
  const editor = zone && (
    <Editor
      key={zone}
      zone={zone}
      mark={editing}
      sheet={!wide}
      problem={errors[NOTE]}
      onKind={(kind) => setKind(zone, kind)}
      onNote={(note) => write(field(noteField(zone)), note)}
      onDone={() => {
        setZone(null);
        // The sheet gives the focus back by itself; the panel's goes to the zone it was about.
        if (wide) toZone(zone);
      }}
    />
  );

  // Seguir with nothing marked: the drawing and «Sin daños visibles» are marked a moment (docs/forms.md).
  const missing = !!errors[STEP_PROBLEM];
  return (
    <div ref={root} className="grid gap-6">
      {/* The drawing these fields are of: the server refuses another type's (saveStep). */}
      <input type="hidden" name="drawing" value={drawing} />
      <div
        data-step-missing={missing || undefined}
        className="grid gap-6 sm:grid-cols-[minmax(0,20.5rem)_minmax(0,1fr)] sm:items-start"
      >
        <div className="grid gap-2">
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
          {/* On a phone the drawing takes the screen's whole width: room for a thumb on its small parts. */}
          <div className="-mx-4 sm:mx-0">
            <div
              data-drawing
              className={cn(
                "relative mx-auto w-full max-w-104 sm:max-w-none",
                none && "cursor-not-allowed opacity-50",
              )}
            >
              <VehicleDrawing
                drawing={drawing}
                marks={marks}
                active={zone}
                focused={focused}
                hovered={none ? null : hovered}
                onZone={none || !live ? undefined : open}
                onHover={none ? undefined : setHovered}
              />
              {live &&
                zones.map((z) => {
                  const m = marks.find((x) => x.zone === z);
                  return (
                    <button
                      key={z}
                      ref={(el) => {
                        if (el) buttons.current.set(z, el);
                        else buttons.current.delete(z);
                      }}
                      type="button"
                      style={zoneAt(drawing, z)}
                      // Off, not disabled: the keyboard still reaches each part and hears why.
                      aria-disabled={none || undefined}
                      aria-describedby={none ? id("nota") : undefined}
                      // A tap leaves no ring: only the keyboard's focus is drawn.
                      onFocus={(e) =>
                        e.currentTarget.matches(":focus-visible") &&
                        setFocused(z)
                      }
                      onBlur={() => setFocused(null)}
                      onClick={() => open(z)}
                      className="pointer-events-none sr-only"
                    >
                      {zoneLabel(z)}
                      {m && `: ${kindLabel(m.kind).toLowerCase()}`}
                    </button>
                  );
                })}
            </div>
          </div>
          <div className="@container relative grid min-h-6">
            <p
              aria-hidden="true"
              data-zone-focused
              className="text-center text-app-label font-bold [grid-area:1/1]"
            >
              {focused && zoneLabel(focused)}
            </p>
            {/* The marks' fields: a list of the parts before the scripts, folded under the drawing so their arrival moves nothing (F2-J5). */}
            <details
              ref={list}
              hidden={live && !listed}
              open={
                zones.some(
                  (z) =>
                    errors[kindField(z)] ||
                    errors[noteField(z)] ||
                    (missing && fields[kindField(z)]),
                ) || undefined
              }
              onToggle={(e) => !e.currentTarget.open && setListed(false)}
              className="[grid-area:1/1]"
            >
              <summary className="absolute -top-2.5 left-1/2 flex min-h-tap w-max -translate-x-1/2 cursor-pointer items-center rounded-pill px-3 font-bold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus">
                Marcar en una lista
              </summary>
              <div className="grid gap-5 pt-10">
                <p className="text-app-label text-ink-muted">
                  Elija el daño de cada parte que tenga uno, con una nota si
                  hace falta.
                </p>
                <ul className="divide-y-2 divide-border-subtle rounded-control border-2 border-border-strong bg-surface-raised">
                  {zones.map((z) => {
                    const name = zoneLabel(z);
                    const kindError = errors[kindField(z)];
                    const noteError = errors[noteField(z)];
                    return (
                      <li key={z} className="grid gap-2 p-3">
                        <span className="font-bold">{name}</span>
                        <div className="grid gap-1.5">
                          <Select
                            // A refused save resets the form: a select goes back to the value it was mounted with.
                            key={fields[kindField(z)] ?? ""}
                            id={id(kindField(z))}
                            name={kindField(z)}
                            aria-label={`${name}: daño`}
                            placeholder="Sin daño"
                            clearable
                            advance={false}
                            options={KINDS}
                            defaultValue={fields[kindField(z)] ?? ""}
                            invalid={!!kindError}
                            describedBy={
                              kindError && id(`${kindField(z)}-error`)
                            }
                          />
                          {kindError && (
                            <FieldError id={id(`${kindField(z)}-error`)}>
                              {kindError}
                            </FieldError>
                          )}
                        </div>
                        <div className="grid gap-1.5">
                          <Input
                            id={id(noteField(z))}
                            name={noteField(z)}
                            aria-label={`${name}: nota`}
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
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </details>
          </div>
        </div>
        <div className="grid gap-5">
          {!zone && (
            <p className="rounded-control border-2 border-dashed border-border-field px-4 py-5 text-ink-muted max-sm:hidden noscript:hidden">
              Al tocar una parte, aquí elige qué daño tiene.
            </p>
          )}
          {wide
            ? editor
            : zone && (
                <Dialog.Root open onOpenChange={(o) => !o && setZone(null)}>
                  <Dialog.Portal>
                    <Dialog.Overlay className="fixed inset-0 z-popover bg-surface-inverse/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
                    <Dialog.Content
                      data-step-fields
                      aria-describedby={undefined}
                      className="surface-app fixed inset-x-0 bottom-0 z-popover max-h-[calc(100svh-2rem)] w-full overflow-y-auto rounded-t-panel border-2 border-border-strong bg-surface-paper px-5 pt-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-lifted outline-none data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in"
                    >
                      {editor}
                    </Dialog.Content>
                  </Dialog.Portal>
                </Dialog.Root>
              )}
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
                      disabled={!live}
                      onClick={() => open(m.zone)}
                      aria-label={`Cambiar ${zoneLabel(m.zone)}: ${kindLabel(m.kind).toLowerCase()}`}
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
                        <span className="text-app-label break-words text-ink-muted">
                          {kindLabel(m.kind)}
                          {m.note && ` · ${m.note}`}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!live}
                      onClick={() => {
                        setKind(m.zone, "");
                        // Its row goes: the focus stays in the step, on the zone it was.
                        toZone(m.zone);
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
      </div>
      {/* One checkbox, with scripts and without: each side excludes the other, both ways (R8, F2-H3). */}
      <div className="sm:max-w-82">
        <NoneChoice
          name={NO_DAMAGE}
          label="Sin daños visibles"
          defaultChecked={fields[NO_DAMAGE] === "1"}
          held={marks.length > 0}
          heldNote={
            marks.length === 1
              ? "Para elegirlo, quite primero el daño marcado."
              : `Para elegirlo, quite primero los ${marks.length} daños marcados.`
          }
          missing={missing}
          holds={() => !!typedDamages(typedIn(root.current))?.length}
        />
      </div>
    </div>
  );
}

// A zone's kind and note: a sheet's content on a phone, a panel beside the drawing from a tablet.
function Editor({
  zone,
  mark,
  sheet,
  problem,
  onKind,
  onNote,
  onDone,
}: {
  zone: string;
  mark: Mark | undefined;
  sheet: boolean;
  // A paste that does not fit the note, said by the step's form.
  problem: string | undefined;
  onKind: (kind: string) => void;
  onNote: (note: string) => void;
  onDone: () => void;
}) {
  const Title = sheet ? Dialog.Title : "h3";
  const note = useId();
  const kinds = useRef<HTMLDivElement>(null);
  // Beside the drawing, the keyboard goes straight to the kinds: the other zones' buttons stand between.
  useEffect(() => {
    if (!sheet)
      (
        kinds.current?.querySelector<HTMLElement>("[aria-pressed=true]") ??
        kinds.current?.querySelector("button")
      )?.focus({ preventScroll: true });
  }, [sheet]);
  return (
    <div
      data-zone-editor
      className={cn(
        "grid gap-4",
        !sheet &&
          "rounded-control border-2 border-border-strong bg-surface-raised p-4",
      )}
    >
      <div className="grid gap-1">
        <p className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
          Daño en
        </p>
        <Title className="font-display text-app-heading font-extrabold text-balance">
          {zoneLabel(zone)}
        </Title>
      </div>
      <OptionTiles ref={kinds} role="group" aria-label="Tipo de daño">
        {DAMAGE_KINDS.map((k) => (
          <OptionButton
            key={k.id}
            pressed={mark?.kind === k.id}
            onClick={() => onKind(k.id)}
          >
            {k.label}
          </OptionButton>
        ))}
      </OptionTiles>
      {/* Drawn before a kind too, so choosing one moves nothing: the sheet keeps its height. */}
      <div className="grid gap-1.5">
        <label htmlFor={note} className="text-app-label font-bold">
          Nota <span className="font-normal text-ink-muted">(opcional)</span>
        </label>
        <Input
          // A new mark starts its note empty.
          key={mark ? "mark" : "none"}
          id={note}
          name={NOTE}
          form={NO_FORM}
          disabled={!mark}
          autoComplete="off"
          maxLength={DAMAGE_NOTE_MAX}
          defaultValue={mark?.note ?? ""}
          placeholder={
            mark ? "Ej.: abajo, cerca de la manija" : "Elija primero el daño"
          }
          onChange={(e) => onNote(e.currentTarget.value)}
          // Enter here is «Listo», never the step's «Seguir».
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onDone();
          }}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem && `${note}-error`}
        />
        {problem && <FieldError id={`${note}-error`}>{problem}</FieldError>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t-2 border-border-subtle pt-4">
        {mark && (
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => {
              onKind("");
              // «Quitar» goes with the mark: the focus stays in the editor, on its first kind.
              kinds.current?.querySelector("button")?.focus();
            }}
            className="mr-auto"
          >
            <Trash aria-hidden="true" weight="bold" />
            Quitar
          </Button>
        )}
        <Button type="button" variant="ink" size="md" onClick={onDone}>
          Listo
        </Button>
      </div>
    </div>
  );
}

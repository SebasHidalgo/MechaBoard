"use client";

import { Check, Minus, Plus } from "@phosphor-icons/react/dist/ssr";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  BELONGING_ITEMS,
  BELONGINGS_NOTE,
  BELONGINGS_NOTE_MAX,
  BELONGINGS_OTHER_MAX,
  BELONGINGS_QTY_MAX,
  belongingFields,
  belongingsFrom,
  belongingsText,
  isBelongingField,
  itemField,
  NOTHING_LEFT,
  OTHER_TEXT,
  qtyField,
  typedBelongings,
} from "@/lib/belongings";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import type { FieldErrors } from "@/shared/result";
import { box, chip, chipLabel, tick } from "./NoneChoice";
import { write } from "./write";

// Step 6's fields (F2-G2): a checkbox per item, drawn as a chip; the same fields before the scripts, which only add the count's buttons and hold «No deja nada».

type Typed = Record<string, string | undefined>;
type Field = HTMLInputElement | HTMLTextAreaElement;
const NAMED = "input[name], textarea[name]";

// The list's fields under a node, as a form would send them.
function typedIn(root: ParentNode | null) {
  const typed: Record<string, string> = {};
  for (const f of root?.querySelectorAll<Field>(NAMED) ?? [])
    if (
      isBelongingField(f.name) &&
      (f.type !== "checkbox" || f.matches(":checked"))
    )
      typed[f.name] = f.value;
  return typed;
}

/** The list a step's form holds now, as the step's value. */
export const belongingsIn = (form: HTMLFormElement | null) =>
  belongingsText(typedBelongings(typedIn(form)));

/** A list written into a step's fields: what was chosen in a draft that went (F2-F3). */
export function putBelongings(form: HTMLFormElement | null, text: string) {
  const fields = belongingFields(belongingsFrom(text));
  for (const f of form?.querySelectorAll<Field>(NAMED) ?? [])
    if (isBelongingField(f.name) && (f.type === "checkbox" || fields[f.name]))
      write(f, fields[f.name] ?? "");
}

// «No deja nada» waits while a chip is chosen, and the chips while it is (F2-H3): by CSS, so the page before the scripts says it too.
const CHOSEN = "[data-item]:checked";
const NONE = "[data-none]:checked";
const waits =
  "group-has-[[data-item]:checked]/belongings:border-border-subtle group-has-[[data-item]:checked]/belongings:bg-surface-sunken group-has-[[data-item]:checked]/belongings:text-ink-muted group-has-[[data-item]:checked]/belongings:hover:border-border-subtle";
const stops =
  "group-has-[[data-none]:checked]/belongings:border-border-subtle group-has-[[data-none]:checked]/belongings:bg-surface-sunken group-has-[[data-none]:checked]/belongings:text-ink-muted group-has-[[data-none]:checked]/belongings:hover:border-border-subtle";
const stepButton =
  "grid w-tap cursor-pointer place-items-center hover:bg-surface-sunken focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken aria-disabled:cursor-not-allowed aria-disabled:text-ink-placeholder aria-disabled:hover:bg-transparent";

export function BelongingFields({
  fields,
  note,
  errors,
}: {
  // The list's fields as saved, or as a refused save sent them.
  fields: Typed;
  note: string;
  errors: FieldErrors;
}) {
  const live = useHydrated();
  const root = useRef<HTMLDivElement>(null);
  const drawn = belongingsText(typedBelongings(fields));
  // The fields are the truth: a kept draft, a carried one and the browser's own memory write there.
  const heard = useCallback((changed: () => void) => {
    const el = root.current;
    el?.addEventListener("input", changed);
    el?.addEventListener("change", changed);
    return () => {
      el?.removeEventListener("input", changed);
      el?.removeEventListener("change", changed);
    };
  }, []);
  const held = useSyncExternalStore(
    heard,
    () =>
      root.current
        ? belongingsText(typedBelongings(typedIn(root.current)))
        : drawn,
    () => drawn,
  );
  const items = belongingsFrom(held) ?? [];
  // A chip chosen, «Otro» before its words too: read from the fields, as the CSS reads it.
  const chosen = useSyncExternalStore(
    heard,
    () => !!root.current?.querySelector(CHOSEN),
    () => BELONGING_ITEMS.some(({ id }) => fields[itemField(id)] === "1"),
  );
  const none = useSyncExternalStore(
    heard,
    () => !!root.current?.querySelector(NONE),
    () => fields[NOTHING_LEFT] === "1",
  );
  const stopped = live && none;
  const field = (name: string) =>
    root.current?.querySelector<Field>(`[name="${name}"]`);
  // Once the click is done: WebKit on Linux has the label focus its checkbox after the handler, which took the cursor back.
  const toWords = (box: HTMLInputElement) =>
    setTimeout(() => {
      const at = document.activeElement;
      if (box.checked && (at === box || at === document.body))
        field(OTHER_TEXT)?.focus();
    }, 0);
  // An item chosen takes «No deja nada» with it: the two never go together.
  useEffect(() => {
    if (chosen)
      write(root.current?.querySelector(`[name="${NOTHING_LEFT}"]`), "");
  }, [chosen]);
  const count = (id: string) =>
    Number(items.find((b) => b.item === id)?.qty ?? 1);
  // The count a button left, said to a screen reader: the field's own change is silent.
  const [said, setSaid] = useState("");
  const step = (id: string, label: string, by: number) => {
    const next = count(id) + by;
    if (next < 1 || next > BELONGINGS_QTY_MAX) return;
    write(field(qtyField(id)), String(next));
    setSaid(`${label}: ${next}`);
  };

  return (
    <div ref={root} className="group/belongings grid gap-6">
      <fieldset className="grid gap-3">
        <legend className={legendClass}>Toque lo que deja</legend>
        <p
          id="lo-que-deja-nota"
          className="hidden text-app-label text-ink-muted group-has-[[data-none]:checked]/belongings:block"
        >
          Desmarque «No deja nada» para marcar lo que deja.
        </p>
        {/* One column on the narrowest phones: a long word («Herramientas») never breaks in its chip. */}
        <div className="grid gap-2 min-[23.5rem]:grid-cols-2 sm:grid-cols-3">
          {BELONGING_ITEMS.map(({ id, label, counted }) => {
            const qty = qtyField(id);
            const problem = errors[qty];
            return (
              <div
                key={id}
                className={cn(
                  "grid content-start gap-1.5",
                  counted && "min-[23.5rem]:col-span-2",
                )}
              >
                <div className={cn(chip, stops)}>
                  <label
                    className={cn(
                      chipLabel,
                      "group-has-[[data-none]:checked]/belongings:cursor-not-allowed",
                    )}
                  >
                    <input
                      id={itemField(id)}
                      type="checkbox"
                      name={itemField(id)}
                      value="1"
                      defaultChecked={fields[itemField(id)] === "1"}
                      aria-disabled={stopped || undefined}
                      aria-describedby={
                        stopped ? "lo-que-deja-nota" : undefined
                      }
                      // Held from being chosen only, by «No deja nada» at the click: taking one off always goes through.
                      onClick={(e) =>
                        e.currentTarget.checked &&
                        root.current?.querySelector(NONE) &&
                        e.preventDefault()
                      }
                      data-item=""
                      data-other={id === "other" ? "" : undefined}
                      // «Otro» opens its words: the cursor goes to them when a person chose it, never when a kept draft did.
                      onChange={
                        id === "other"
                          ? (e) =>
                              e.nativeEvent.isTrusted &&
                              toWords(e.currentTarget)
                          : undefined
                      }
                      className="sr-only"
                    />
                    <span aria-hidden="true" className={box}>
                      <Check weight="bold" className={tick} />
                    </span>
                    <span className="min-w-0 break-words">{label}</span>
                  </label>
                  {counted && (
                    // How many, once chosen: a field before the scripts, with its two buttons after; a problem shows it whatever its chip.
                    <div
                      className={cn(
                        "items-stretch border-l-2 border-border-strong bg-surface-raised text-ink",
                        problem ? "flex" : "hidden group-has-checked/chip:flex",
                      )}
                    >
                      {live && (
                        <button
                          type="button"
                          aria-label={`${label}: una menos`}
                          aria-disabled={count(id) <= 1 || undefined}
                          onClick={() => step(id, label, -1)}
                          className={stepButton}
                        >
                          <Minus aria-hidden="true" weight="bold" />
                        </button>
                      )}
                      <input
                        id={qty}
                        name={qty}
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={1}
                        defaultValue={fields[qty] || "1"}
                        aria-label={`${label}: cuántas`}
                        aria-invalid={problem ? true : undefined}
                        aria-describedby={problem && `${qty}-error`}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-11 bg-transparent text-center numeric font-bold focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus aria-invalid:bg-danger-soft aria-invalid:text-danger"
                      />
                      {live && (
                        <button
                          type="button"
                          aria-label={`${label}: una más`}
                          aria-disabled={
                            count(id) >= BELONGINGS_QTY_MAX || undefined
                          }
                          onClick={() => step(id, label, 1)}
                          className={stepButton}
                        >
                          <Plus aria-hidden="true" weight="bold" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {problem && (
                  <FieldError id={`${qty}-error`}>{problem}</FieldError>
                )}
              </div>
            );
          })}
        </div>
        <p role="status" className="sr-only">
          {said}
        </p>
        {/* Shown while «Otro» is chosen, before the scripts too; a problem shows it whatever its chip. */}
        <div
          className={cn(
            "gap-1.5",
            errors[OTHER_TEXT]
              ? "grid"
              : "hidden group-has-[[data-other]:checked]/belongings:grid",
          )}
        >
          <label htmlFor={OTHER_TEXT} className="text-app-label font-bold">
            ¿Qué más deja?
          </label>
          <Input
            id={OTHER_TEXT}
            name={OTHER_TEXT}
            autoComplete="off"
            maxLength={BELONGINGS_OTHER_MAX}
            defaultValue={fields[OTHER_TEXT] ?? ""}
            placeholder="Ej.: lentes de sol, un paraguas"
            aria-invalid={errors[OTHER_TEXT] ? true : undefined}
            aria-describedby={errors[OTHER_TEXT] && `${OTHER_TEXT}-error`}
          />
          {errors[OTHER_TEXT] && (
            <FieldError id={`${OTHER_TEXT}-error`}>
              {errors[OTHER_TEXT]}
            </FieldError>
          )}
        </div>
      </fieldset>

      <div className="grid gap-2 border-t-2 border-border-subtle pt-5">
        {/* Off while something is chosen, not disabled: the keyboard still reaches it and hears why. */}
        <div className={cn(chip, waits)}>
          <label
            className={cn(
              chipLabel,
              "justify-center group-has-[[data-item]:checked]/belongings:cursor-not-allowed",
            )}
          >
            <input
              type="checkbox"
              name={NOTHING_LEFT}
              value="1"
              defaultChecked={fields[NOTHING_LEFT] === "1"}
              data-none=""
              aria-disabled={(live && chosen) || undefined}
              aria-invalid={errors[NOTHING_LEFT] ? true : undefined}
              aria-describedby={
                [
                  live && chosen && "no-deja-nota",
                  errors[NOTHING_LEFT] && `${NOTHING_LEFT}-error`,
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              // Held from being chosen only, by what the fields hold at the click: taking it off always goes through.
              onClick={(e) =>
                root.current?.querySelector(CHOSEN) &&
                e.currentTarget.checked &&
                e.preventDefault()
              }
              className="sr-only"
            />
            <span aria-hidden="true" className={box}>
              <Check weight="bold" className={tick} />
            </span>
            No deja nada
          </label>
        </div>
        <p
          id="no-deja-nota"
          className="hidden text-app-label text-ink-muted group-has-[[data-item]:checked]/belongings:block"
        >
          Para elegirlo, quite primero lo marcado.
        </p>
        {errors[NOTHING_LEFT] && (
          <FieldError id={`${NOTHING_LEFT}-error`}>
            {errors[NOTHING_LEFT]}
          </FieldError>
        )}
      </div>

      <div className="grid gap-1.5">
        <label htmlFor={BELONGINGS_NOTE} className="text-app-label font-bold">
          Nota <span className="font-normal text-ink-muted">(opcional)</span>
        </label>
        <Textarea
          id={BELONGINGS_NOTE}
          name={BELONGINGS_NOTE}
          rows={2}
          maxLength={BELONGINGS_NOTE_MAX}
          defaultValue={note}
          placeholder="Ej.: la gata va bajo el asiento de atrás"
          aria-invalid={errors[BELONGINGS_NOTE] ? true : undefined}
          aria-describedby={
            errors[BELONGINGS_NOTE] && `${BELONGINGS_NOTE}-error`
          }
        />
        {errors[BELONGINGS_NOTE] && (
          <FieldError id={`${BELONGINGS_NOTE}-error`}>
            {errors[BELONGINGS_NOTE]}
          </FieldError>
        )}
      </div>
    </div>
  );
}

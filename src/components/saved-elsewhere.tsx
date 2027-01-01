"use client";

import {
  useEffectEvent,
  useLayoutEffect,
  useState,
  type RefObject,
} from "react";
import { CompareList } from "@/components/compare-list";
import { ConflictDialog } from "@/components/conflict-dialog";
import { useKept } from "@/components/kept-form";
import { SeeChanges } from "@/components/see-changes";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { toast } from "@/components/ui/toast";
import {
  BASE,
  baseIn,
  changedSince,
  compareForms,
  type FormPart,
  type FormValues,
} from "@/lib/form-changes";
import { otherOf } from "@/lib/step-values";
import type { ActionResult } from "@/shared/result";

/** What the page has saved of an edit form's row: its values as the form shows them, its revision, and who saved last. */
export type Saved<V extends FormValues> = {
  values: V;
  revision?: number;
  by: { id: string | null; name: string | null } | null;
};
type Sent = Record<string, string>;
const valuesIn = <V extends FormValues>(
  parts: readonly FormPart<V>[],
  sent: Partial<Sent>,
) =>
  Object.fromEntries(
    parts.flatMap((p) => p.fields).map((f) => [f, sent[f] ?? ""]),
  ) as V;

/** Someone else's save of what an edit form shows (docs/forms.md, "Someone else's save"): the fields stay as drawn, a stale save is refused, and the two versions are compared. */
export function useSavedElsewhere<V extends FormValues>({
  form,
  parts,
  what,
  now,
  me,
  page,
  state,
  pending,
  toastId,
  values = (sent) => valuesIn(parts, sent),
  fields = (v) => v,
  stays = () => undefined,
  loose = () => false,
}: {
  form: RefObject<HTMLFormElement | null>;
  parts: readonly FormPart<V>[];
  // What was saved, as the notice says it: «este cliente».
  what: string;
  now: Saved<V>;
  me: string;
  // The form's own address: theirs, before the scripts.
  page: string;
  state: ActionResult<unknown> | null;
  pending: boolean;
  // The form's own toast: a choice between the two answers it.
  toastId: string;
  // A form whose fields are not its values (a correction's marks): what it sends as values, over what it was drawn from and what is saved now; and values as its fields, over what was sent.
  values?: (sent: Sent, drawn: V, now: V) => V;
  fields?: (v: V, sent: Sent) => Record<string, string>;
  // What is left in the form over theirs when theirs is chosen: something typed that was no part of the choice.
  stays?: (sent: Sent, drawn: V, now: V) => Sent | undefined;
  // Whether it holds something typed that is no value yet, and so still unsaved.
  loose?: () => boolean;
}) {
  const kept = useKept();
  const names = parts.flatMap((p) => p.fields);
  // As the form was drawn: the page's live fetches re-render it, and change no field (docs/realtime.md, rule 6). A draft back from a reload is drawn from the save it was typed over.
  const [drawn, setDrawn] = useState(() => {
    const older = kept.from && baseIn<V>(kept.from, names);
    if (!older) return now;
    return {
      ...now,
      values: { ...now.values, ...older },
      revision: Number(kept.from?.revision) || undefined,
    };
  });
  // Sent before the scripts from a page someone saved since, whatever refused it («Ver marcas» too): it came back drawn from theirs, with this person's changes over it.
  const [back] = useState(() => {
    const sent = state?.ok === false ? state.values : undefined;
    const older = sent && baseIn<V>(sent, names);
    if (!older || !changedSince(parts, older, now.values)) return null;
    const both = compareForms(
      parts,
      older,
      now.values,
      values(sent, older, now.values),
    );
    // Both wrote the same: nothing to choose, nothing said.
    if (!both.rows.length && !both.also.length) return null;
    return { state, other: otherOf(now.by, me), ...both };
  });
  const came = back?.state === state ? back : null;
  const [seen, setSeen] = useState(state);
  const [mine, setMine] = useState<Sent | null>(null);
  const refused = state?.ok === false && !!state.rowChanged;
  let at = drawn;
  if (state !== seen) {
    setSeen(state);
    // Its own save, in place: the fields are what the page has now.
    if (state?.ok) setDrawn((at = now));
    setMine(refused ? (state.values ?? {}) : null);
  }
  const moved = changedSince(parts, at.values, now.values);
  const other = otherOf(now.by, me);
  const title = (by: typeof other) =>
    `${by.name} guardó ${what} mientras usted escribía`;
  const versus = (typed: Sent) =>
    compareForms(
      parts,
      at.values,
      now.values,
      values(typed, at.values, now.values),
    );
  const typedNow = (): Sent =>
    Object.fromEntries(
      [...new FormData(form.current ?? undefined)].map(([name, v]) => [
        name,
        String(v),
      ]),
    );
  // Both saved the same: what is on screen is what is saved, and there is nothing to choose.
  const settled = (typed: Sent) => {
    const { rows, also } = versus(typed);
    if (rows.length || also.length) return false;
    setDrawn(now);
    if (!loose()) kept.saved();
    return true;
  };
  const arrived = useEffectEvent(() => {
    if (moved && kept.waiting && !pending) settled(typedNow());
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read off the fields, before the notice is painted
  useLayoutEffect(() => arrived(), [moved, kept.waiting, now.revision]);
  const compared = mine && moved ? versus(mine) : null;
  // Drawn again from the newest save, with nothing left of what the last answer said.
  const again = (typed?: Sent, left?: Sent) => {
    toast.dismiss(toastId);
    kept.again(typed, left);
  };
  // Sent and refused; drawn over the newer save by «Guardar lo mío», until it is answered.
  const sent =
    state?.ok === false ? state.values : state ? undefined : kept.typed;

  return {
    /** The fields' values as drawn. */
    drawn: at.values,
    /** What the form shows over them: what was sent, or this person's changes over the newer save. */
    sent: came ? fields(came.merged, sent ?? {}) : sent,
    /** The refusal is said here, never in a toast too. */
    said: refused && (!!came || moved),
    /** Sent with the form: what it was drawn from. */
    hidden: names.length > 0 && (
      <>
        <input
          type="hidden"
          name="revision"
          value={(moved ? at : now).revision ?? ""}
        />
        {names.map((f) => (
          <input
            key={f}
            type="hidden"
            name={`${BASE}${f}`}
            value={at.values[f]}
          />
        ))}
      </>
    ),
    /** Before the scripts, at the form's top: the two versions. */
    comparison: came && (
      <div role="status" className="grid gap-4">
        <Notice tone="warning" title={title(came.other)}>
          No se guardó nada todavía. Lo que usted escribió sigue en el
          formulario: guárdelo de nuevo si se queda con lo suyo.
        </Notice>
        <CompareList other={came.other} rows={came.rows} also={came.also} />
        <a
          href={page}
          data-leaves-form
          className={buttonVariants({
            variant: "outline",
            size: "md",
            className: "justify-self-start",
          })}
        >
          Usar lo de {came.other.of}
        </a>
      </div>
    ),
    /** After the form's save button, where it moves nothing: someone else saved, and the choice. */
    notice: (
      <div role="status" className="empty:hidden">
        {moved && (kept.waiting || refused) && (
          <Notice tone="warning" title={title(other)}>
            <span className="grid justify-items-start gap-3">
              <span>Lo que usted escribió sigue aquí; no se cambió nada.</span>
              <SeeChanges
                // A save on its way holds the fields: what they say can't be read.
                disabled={pending}
                onOpen={() => {
                  const typed = typedNow();
                  if (!settled(typed)) setMine(typed);
                }}
              />
            </span>
          </Notice>
        )}
        {compared && (
          <ConflictDialog
            open
            onOpenChange={(open) => !open && setMine(null)}
            other={other}
            title={title(other)}
            rows={compared.rows}
            also={compared.also}
            opener={() =>
              form.current?.querySelector<HTMLElement>(
                "[type=submit]:not([hidden], [aria-hidden=true])",
              )
            }
            onTheirs={() => {
              const left = stays(mine ?? {}, at.values, now.values);
              again(left && fields(now.values, left), left);
            }}
            onMine={() => again(fields(compared.merged, mine ?? {}))}
          />
        )}
      </div>
    ),
  };
}

"use client";

import { useState, type RefObject } from "react";
import { CompareList } from "@/components/compare-list";
import { ConflictDialog } from "@/components/conflict-dialog";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import {
  BASE,
  baseIn,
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
  values = (sent) => valuesIn(parts, sent),
  fields = (v) => v,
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
  // A form whose fields are not its values (a correction's marks): what it sends as values, and values as its fields.
  values?: (sent: Sent) => V;
  fields?: (v: V) => Record<string, string>;
}) {
  const kept = useKept();
  // As the form was drawn: the page's live fetches re-render it, and change no field (docs/realtime.md, rule 6).
  const [drawn, setDrawn] = useState(now);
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
  const names = parts.flatMap((p) => p.fields);
  const moved =
    compareForms(parts, at.values, now.values, at.values).also.length > 0;
  const other = otherOf(now.by, me);
  const title = `${other.name} guardó ${what} mientras usted escribía`;

  // Refused before the scripts: the page came back with theirs, and says inline what the form still holds of this person's.
  const sent = state?.ok === false ? state.values : undefined;
  const back =
    refused && state.carried && sent
      ? compareForms(
          parts,
          baseIn<V>(sent, names) ?? at.values,
          at.values,
          values(sent),
        )
      : null;
  const compared =
    mine && moved
      ? compareForms(parts, at.values, now.values, values(mine))
      : null;

  return {
    /** The fields' values as drawn. */
    drawn: at.values,
    /** What the form shows over them: what was sent, or this person's changes over the newer save. */
    sent: back ? fields(back.merged) : (sent ?? kept.typed),
    /** The refusal is said here, never in a toast too. */
    said: !!back || (refused && moved),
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
    /** Before the scripts, at the form's top: the two versions, once refused. */
    comparison: back && (
      <div role="status" className="grid gap-4">
        <Notice tone="warning" title={title}>
          No se guardó nada todavía. Lo que usted escribió sigue en el
          formulario: guárdelo de nuevo si se queda con lo suyo.
        </Notice>
        <CompareList other={other} rows={back.rows} also={back.also} />
        <a
          href={page}
          data-leaves-form
          className={buttonVariants({
            variant: "outline",
            size: "md",
            className: "justify-self-start",
          })}
        >
          Usar lo de {other.of}
        </a>
      </div>
    ),
    /** By the save button, where it moves no field: someone else saved, and the choice. */
    notice: (
      <div role="status" className="empty:hidden">
        {moved && (kept.waiting || refused) && (
          <Notice tone="warning" title={title}>
            <span className="grid justify-items-start gap-3">
              <span>Lo que usted escribió sigue aquí; no se cambió nada.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                // A save on its way holds the fields: what they say can't be read.
                disabled={pending}
                onClick={() =>
                  setMine(
                    Object.fromEntries(
                      [...new FormData(form.current ?? undefined)].map(
                        ([name, v]) => [name, String(v)],
                      ),
                    ),
                  )
                }
              >
                Ver cambios
              </Button>
            </span>
          </Notice>
        )}
        {compared && (
          <ConflictDialog
            open
            onOpenChange={(open) => !open && setMine(null)}
            other={other}
            title={title}
            rows={compared.rows}
            also={compared.also}
            onTheirs={() => kept.again()}
            onMine={() => kept.again(fields(compared.merged))}
          />
        )}
      </div>
    ),
  };
}

// Two saves of one form (docs/forms.md, "Someone else's save"): what someone else changed, what this person changed, and both together.

export type FormValues = Record<string, string>;
/** Fields that only make sense together: a change to one is a change to all. */
export type FormPart<V extends FormValues> = {
  fields: readonly (keyof V & string)[];
  // What a person reads of them, and what tells a change; null where a version has none to show.
  rows: readonly { label: string; shown: (v: V) => string | null }[];
  // Mine as it is saved over theirs, where that is not mine as typed.
  over?: (mine: V, theirs: V) => V;
};
/** A field as it is saved now, next to how this person left it; `untouched`, the other person never changed it. */
export type Compared = {
  label: string;
  theirs: string;
  mine: string;
  untouched?: boolean;
};

/** Each field as the form was drawn is sent beside it, under this name. */
export const BASE = "base_";
/** The form as it was drawn, from what it sent; null when it did not say. */
export function baseIn<V extends FormValues>(
  sent: Partial<FormValues>,
  fields: readonly (keyof V & string)[],
): V | null {
  const base: FormValues = {};
  for (const f of fields) {
    const v = sent[`${BASE}${f}`];
    if (v === undefined) return null;
    base[f] = v;
  }
  return base as V;
}

const said = (v: string | null) =>
  v === null ? null : v.replace(/\r\n/g, "\n").trim() || "Nada";

export function compareForms<V extends FormValues>(
  parts: readonly FormPart<V>[],
  base: V,
  theirs: V,
  mine: V,
) {
  const merged = { ...theirs };
  const read = parts.map(({ fields, rows, over }) => {
    const words = (v: V) => rows.map((r) => said(r.shown(v)));
    const drawn = words(base);
    const own = words(mine).some((w, i) => w !== drawn[i])
      ? (over?.(mine, theirs) ?? mine)
      : null;
    if (own) for (const f of fields) merged[f] = own[f];
    return { rows, words, drawn, own };
  });
  const rows: Compared[] = [];
  // Theirs alone: kept whichever is chosen.
  const also: { label: string; value: string }[] = [];
  for (const { rows: labels, words, drawn, own } of read) {
    const [saved, kept] = [words(theirs), words(own ?? merged)];
    labels.forEach(({ label }, i) => {
      const [base, theirs, mine] = [drawn[i], saved[i], kept[i]];
      if (theirs === null || mine === null) return;
      const untouched = theirs === base;
      if (theirs !== mine && (own || !untouched))
        rows.push({ label, theirs, mine, ...(untouched && { untouched }) });
      else if (!own && !untouched) also.push({ label, value: theirs });
    });
  }
  return { merged, rows, also };
}

/** Whether something the form shows was saved since: from how it was drawn to how it is. */
export const changedSince = <V extends FormValues>(
  parts: readonly FormPart<V>[],
  base: V,
  now: V,
) => compareForms(parts, base, now, base).also.length > 0;

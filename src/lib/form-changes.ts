// Two saves of one form (docs/forms.md, "Someone else's save"): what someone else changed, what this person changed, and both together.

export type FormValues = Record<string, string>;
/** Fields that only make sense together: a change to one is a change to all. */
export type FormPart<V extends FormValues> = {
  fields: readonly (keyof V & string)[];
  // What a person reads of them, and what tells a change; null where a version has none to show.
  rows: readonly {
    label: string;
    shown: (v: V) => string | null;
    plate?: true;
  }[];
  // Mine as it is saved over theirs, where that is not mine as typed.
  over?: (mine: V, theirs: V) => V;
  // Changed by me, a field of another part it can't be saved without: mine of that part goes with it.
  takes?: (mine: V, theirs: V) => (keyof V & string) | null;
};
/** A field as it is saved now, next to how this person left it; `untouched`, the other person never changed it. */
export type Compared = {
  label: string;
  theirs: string;
  mine: string;
  untouched?: boolean;
  // A plate: in its own face.
  plate?: true;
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
  const wordsOf =
    ({ rows }: FormPart<V>) =>
    (v: V) =>
      rows.map((r) => said(r.shown(v)));
  const changed = parts.map((p) => {
    const [drawn, typed] = [base, mine].map(wordsOf(p));
    return typed.some((w, i) => w !== drawn[i]);
  });
  const taken = parts.map((p, i) => changed[i] && p.takes?.(mine, theirs));
  const read = parts.map((p, i) => {
    const words = wordsOf(p);
    const own =
      changed[i] || p.fields.some((f) => taken.includes(f))
        ? (p.over?.(mine, theirs) ?? mine)
        : null;
    if (own) for (const f of p.fields) merged[f] = own[f];
    return { rows: p.rows, words, own };
  });
  const rows: Compared[] = [];
  // Theirs alone: it stays whichever is chosen.
  const also: { label: string; value: string; plate?: true }[] = [];
  for (const { rows: labels, words, own } of read) {
    const [drawn, typed, saved, kept] = [
      words(base),
      words(mine),
      words(theirs),
      words(own ?? merged),
    ];
    labels.forEach(({ label, plate }, i) => {
      const [theirs, mine] = [saved[i], kept[i]];
      if (theirs === null || mine === null) return;
      const untouched = theirs === drawn[i];
      if (theirs !== mine && (own || !untouched))
        rows.push({
          label,
          theirs,
          mine,
          ...(untouched && { untouched }),
          ...(plate && { plate }),
        });
      else if (!untouched && typed[i] === drawn[i])
        also.push({ label, value: theirs, ...(plate && { plate }) });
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

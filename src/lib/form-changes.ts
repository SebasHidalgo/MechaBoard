// Two saves of one form (docs/forms.md, "Someone else's save"): what someone else changed, what this person changed, and both together.

export type FormValues = Record<string, string>;
/** Fields that only make sense together: a change to one is a change to all. */
export type FormPart<V extends FormValues> = {
  fields: readonly (keyof V & string)[];
  // What a person reads of them, and what tells a change; null where a version has none to show.
  rows: readonly { label: string; shown: (v: V) => string | null }[];
};
/** A field as the other person saved it, next to how this person left it. */
export type Compared = { label: string; theirs: string; mine: string };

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
  const rows: Compared[] = [];
  // Theirs alone: kept whichever is chosen.
  const also: { label: string; value: string }[] = [];
  for (const part of parts) {
    const read = part.rows.map(({ label, shown }) => ({
      label,
      base: said(shown(base)),
      theirs: said(shown(theirs)),
      mine: said(shown(mine)),
    }));
    if (read.some((r) => r.mine !== r.base)) {
      for (const f of part.fields) merged[f] = mine[f];
      for (const { label, theirs, mine } of read)
        if (theirs !== null && mine !== null && theirs !== mine)
          rows.push({ label, theirs, mine });
    } else
      for (const { label, base, theirs } of read)
        if (theirs !== null && theirs !== base)
          also.push({ label, value: theirs });
  }
  return { merged, rows, also };
}

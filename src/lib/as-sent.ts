/** A form's values after a refusal: each field as it was sent, a cleared one empty, never as saved (docs/forms.md). */
export function asSent<T extends Record<string, string>>(
  saved: T,
  sent: Record<string, string> | undefined,
  fields: readonly (keyof T & string)[] = Object.keys(saved),
): T {
  if (!sent) return saved;
  const shown: Record<string, string> = { ...saved };
  for (const f of fields) shown[f] = sent[f] ?? "";
  return shown as T;
}

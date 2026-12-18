// A field read as React takes the page over (docs/forms.md, "What's kept when you leave"): a try React threw away already wrote a text area's saved text.
const firsts = new WeakMap<object, string>();

/** What the field held the first time it was asked: every later try reads the same. */
export function firstValue(field: { value: string }): string {
  const seen = firsts.get(field);
  if (seen !== undefined) return seen;
  firsts.set(field, field.value);
  return field.value;
}

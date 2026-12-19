// A field read as React takes the page over (docs/forms.md, "What's kept when you leave"): a try React threw away already wrote a text area's saved text.
const firsts = new WeakMap<object, string>();

/** What the field held the first time it was asked: every later try reads the same. */
export function firstValue(field: { value: string }): string {
  const seen = firsts.get(field);
  if (seen !== undefined) return seen;
  firsts.set(field, field.value);
  return field.value;
}

/** What to put back in a field once React took it over: the text typed (or cleared) before the scripts, only where React wrote the saved text over it; never over what was typed since. */
export function typedBack(
  typed: string | null,
  now: string,
  saved: string,
): string | null {
  return typed !== null && now !== typed && now === saved ? typed : null;
}

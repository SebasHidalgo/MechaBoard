/** Writes a field as a person would: the form, its kept draft and the step's own view all hear it. */
export function write(f: Element | null | undefined, value: string) {
  if (f instanceof HTMLInputElement && f.type === "checkbox") {
    if (f.checked !== (value === "1")) f.click();
  } else if (
    (f instanceof HTMLInputElement ||
      f instanceof HTMLSelectElement ||
      f instanceof HTMLTextAreaElement) &&
    f.value !== value
  ) {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(f),
      "value",
    )?.set?.call(f, value);
    f.dispatchEvent(new Event("input", { bubbles: true }));
    f.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

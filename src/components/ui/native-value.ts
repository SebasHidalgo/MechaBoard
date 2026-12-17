// A value written into a field as a person's choice, so React and the form hear it (KeptForm, useFieldErrors); false when it was already there.
export function setNative(
  el: HTMLSelectElement | HTMLInputElement,
  value: string,
) {
  if (el.value === value) return false;
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(el),
    "value",
  )?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

// A filled text area as React takes the page over (docs/forms.md, "Before the scripts"): its one write of the saved text is dropped while held.
const held = new WeakSet<object>();
const patched = new WeakSet<object>();

/** Lets a held field ignore writes to its `value`, once per prototype; reads, and every field not held, behave as the browser's own. */
export function holdable(proto: object) {
  if (patched.has(proto)) return;
  const own = Object.getOwnPropertyDescriptor(proto, "value");
  if (!own?.get || !own.set) return;
  const { set } = own;
  Object.defineProperty(proto, "value", {
    ...own,
    set(this: object, value: unknown) {
      if (!held.has(this)) set.call(this, value);
    },
  });
  patched.add(proto);
}

/** Until `release`, a write to this field's `value` does nothing: what is on screen, typed before the scripts or while they arrive, stays. */
export const hold = (field: object) => {
  held.add(field);
};

export const release = (field: object) => {
  held.delete(field);
};

let pointer = false;
if (typeof document !== "undefined") {
  const hear = (type: string, by: boolean) =>
    document.addEventListener(type, () => void (pointer = by), true);
  hear("pointerdown", true);
  hear("keydown", false);
}

/** Whether the last thing pressed was a finger or a mouse, not a key: `:focus-visible` matches a focus given by a script after typing, whatever closed the field. */
export const tapped = () => pointer;

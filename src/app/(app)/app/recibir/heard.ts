/** A step's fields as a store hears them: each change, and each tap once it is over, since React draws a held checkbox's tap before the page takes it back. */
export function hearFields(el: HTMLElement | null, changed: () => void) {
  const settled = () => setTimeout(changed, 0);
  el?.addEventListener("input", changed);
  el?.addEventListener("change", changed);
  el?.addEventListener("click", settled);
  return () => {
    el?.removeEventListener("input", changed);
    el?.removeEventListener("change", changed);
    el?.removeEventListener("click", settled);
  };
}

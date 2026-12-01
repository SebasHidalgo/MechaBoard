import type { ToastSpec } from "./toast-store";

// Answers after a redirect travel as ?aviso=<code>: a link can never put its own words in a toast.
const FLASH = {
  salio: { variant: "success", text: "Salió del taller." },
} as const satisfies Record<string, Omit<ToastSpec, "id">>;

export type FlashCode = keyof typeof FLASH;

export function flashOf(code: string | null): Omit<ToastSpec, "id"> | null {
  return code && Object.hasOwn(FLASH, code) ? FLASH[code as FlashCode] : null;
}

import type { ActionResult } from "@/shared/result";
import type { ToastVariant } from "./toast-store";

type Answer = { variant: ToastVariant; text: string; reload?: true };

/** A refusal's toast, or null when one of the form's own `fields` shows it (docs/design-system.md, "Messages"). */
export function refusalToast(
  state: ActionResult<unknown> | null,
  fields: readonly string[] = [],
): Answer | null {
  if (!state || state.ok) return null;
  if (state.stale)
    return { variant: "warning", text: state.error, reload: true };
  const errors = Object.entries(state.fieldErrors ?? {}).filter(([, v]) => v);
  const elsewhere = errors.find(([field]) => !fields.includes(field));
  if (errors.length && !elsewhere) return null;
  return {
    variant: state.tone ?? "error",
    text: elsewhere?.[1] ?? state.error,
  };
}

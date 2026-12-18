import type { ActionResult } from "@/shared/result";
import type { ToastVariant } from "./toast-store";

type Answer = {
  variant: ToastVariant;
  text: string;
  reload?: true;
  from?: readonly string[];
};

// The address's marker of an answer carried to the form's page (src/server/actions/carry.ts).
export const ANSWER_PARAM = "respuesta";
/** A button that sends the form back to its page with a dependent list filled, before the scripts (docs/forms.md). */
export const RELOAD = "recargar";
const FROM = [ANSWER_PARAM] as const;
// A carried answer without what was sent (not signed in, a one-time code, a full store): the fields come back empty.
const RETYPE =
  "No se guardó: corrija lo marcado y revise los demás datos antes de guardar.";

/** A refusal's toast, or null when one of the form's own `fields` shows it (docs/design-system.md, "Messages"). */
export function refusalToast(
  state: ActionResult<unknown> | null,
  fields: readonly string[] = [],
): Answer | null {
  if (!state || state.ok) return null;
  // A reload is no refusal: only what it cleared, said.
  if (state.reloaded)
    return state.error
      ? { variant: state.tone ?? "info", text: state.error }
      : null;
  if (state.stale)
    return { variant: "warning", text: state.error, reload: true };
  const from = state.carried ? { from: FROM } : {};
  const errors = Object.entries(state.fieldErrors ?? {}).filter(([, v]) => v);
  const elsewhere = errors.find(([field]) => !fields.includes(field));
  if (errors.length && !elsewhere)
    return state.carried && !state.values
      ? { variant: "warning", text: RETYPE, ...from }
      : null;
  return {
    variant: state.tone ?? "error",
    text: elsewhere?.[1] ?? state.error,
    ...from,
  };
}

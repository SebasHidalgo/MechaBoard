import { toast } from "@/components/ui/toast";
import type { ActionResult } from "@/shared/result";

/** A move refused because the order changed: said as it comes, since the page drawn again in it may have no form (docs/forms.md). */
export function hearChanged(answer: ActionResult<unknown> | null) {
  if (answer && !answer.ok && answer.rowChanged)
    toast[answer.tone ?? "warning"](answer.error, { id: "orden" });
}
/** The answers a form still says itself: a field's are its fields', one carried before the scripts its page's. */
export const leftToSay = (state: ActionResult<unknown> | null) =>
  state && !state.ok && state.rowChanged && !state.carried ? null : state;

import "server-only";
import type { FieldErrors, Tone } from "@/shared/result";

// A refusal in the action's own words. `changed`: something was saved anyway; `rowChanged`: the page showed a row that changed elsewhere.
export class Refusal extends Error {
  name = "Refusal";
  constructor(
    message: string,
    public options: {
      fieldErrors?: FieldErrors;
      changed?: boolean;
      rowChanged?: boolean;
      reason?: string;
      tone?: Tone;
    } = {},
  ) {
    super(message);
  }
}

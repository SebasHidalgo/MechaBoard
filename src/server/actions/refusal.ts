import "server-only";
import type { FieldErrors, Tone } from "@/shared/result";

// A refusal in the action's own words. `changed`: something was saved anyway (the pages revalidate).
export class Refusal extends Error {
  name = "Refusal";
  constructor(
    message: string,
    public options: {
      fieldErrors?: FieldErrors;
      changed?: boolean;
      reason?: string;
      tone?: Tone;
    } = {},
  ) {
    super(message);
  }
}

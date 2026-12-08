import "server-only";
import { ZodError } from "zod";

// A customer or vehicle that is not in this shop, or no longer there.
export class NotFoundError extends Error {
  name = "NotFoundError";
}

// A field the database refuses too, said the way the schemas say it.
export const fieldError = (field: string) =>
  new ZodError([{ code: "custom", path: [field], message: "Invalid input" }]);

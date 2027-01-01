import "server-only";
import { ZodError } from "zod";
import type { OpenOrder } from "../orders/open";

export { CustomerErasedError } from "@/server/db";

// A customer or vehicle that is not in this shop, or no longer there.
export class NotFoundError extends Error {
  name = "NotFoundError";
  constructor(public what: "customer" | "vehicle") {
    super(what);
  }
}

// A vehicle moved to the customer who already owns it.
export class SameOwnerError extends Error {
  name = "SameOwnerError";
}

// The name typed to confirm an erasure is not the customer's (R16, F2-K).
export class OtherNameError extends Error {
  name = "OtherNameError";
}

// The vehicle is in the shop, in an open order (docs/f3.md, R7, R8): not received again, nor its customer erased, until it is delivered.
export class VehicleInShopError extends Error {
  name = "VehicleInShopError";
  constructor(public order: OpenOrder) {
    super("open order");
  }
}

// A field the database refuses too, said the way the schemas say it.
export const fieldError = (field: string) =>
  new ZodError([{ code: "custom", path: [field], message: "Invalid input" }]);

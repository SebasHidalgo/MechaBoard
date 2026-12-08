import "server-only";

// A customer or vehicle that is not in this shop, or no longer there.
export class NotFoundError extends Error {
  name = "NotFoundError";
}

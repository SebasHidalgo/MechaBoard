import "server-only";
import { z } from "zod";

// The revision a form was drawn with, as it sends it (docs/forms.md, "Someone else's save"): one that is none matches no row, so the save is refused as stale.
const MAX = 2_147_483_647;
export const revisionOf = (sent: unknown) => {
  const n = Number(sent);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX ? n : -1;
};
export const revisionField = z.unknown().transform(revisionOf);

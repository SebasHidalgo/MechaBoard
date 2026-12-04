import "server-only";
import { z } from "zod";
import { isCantonCode } from "@/lib/costa-rica";
import { phoneSchema } from "@/server/modules/people/profile";

export { membershipsOf } from "@/server/db/identity";
// The app (src/app) reaches the database's errors through the modules.
export { BusyError } from "@/server/db";

export const newShopSchema = z.object({
  name: z.string().trim().min(2).max(120),
  // The official canton code (src/lib/costa-rica.ts), e.g. "103" for Desamparados.
  canton: z.string().refine(isCantonCode),
  phone: phoneSchema,
});

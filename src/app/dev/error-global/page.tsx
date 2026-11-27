import { connection } from "next/server";
import { ESCALATE_DIGEST } from "@/lib/error-copy";

export const instant = false;

// Breaks past error.tsx, at request time: the global error screen as a failing root layout shows
// it (e2e). Dev routes only (src/lib/dev-routes.ts).
export default async function Page(): Promise<never> {
  await connection();
  throw Object.assign(new Error("The global error screen's test page"), {
    digest: ESCALATE_DIGEST,
  });
}

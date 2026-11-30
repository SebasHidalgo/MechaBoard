import { connection } from "next/server";
import { ESCALATE_DIGEST } from "@/lib/error-copy";

export const instant = false;

// The global error screen as a failing root layout shows it, for the e2e (src/lib/dev-routes.ts).
export default async function Page(): Promise<never> {
  await connection();
  throw Object.assign(new Error("The global error screen's test page"), {
    digest: ESCALATE_DIGEST,
  });
}

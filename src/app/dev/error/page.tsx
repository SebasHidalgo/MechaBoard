import { connection } from "next/server";

// The error screen as a person would see it, for the e2e (src/lib/dev-routes.ts).
export const instant = false;

export default async function Page(): Promise<never> {
  await connection();
  throw new Error("The error screen's own test page (/dev/error)");
}

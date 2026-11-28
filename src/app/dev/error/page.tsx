import { connection } from "next/server";

// Breaks while rendering, at request time: the error screen as a person would see it (e2e). Dev
// routes only (src/lib/dev-routes.ts).
export const instant = false;

export default async function Page(): Promise<never> {
  await connection();
  throw new Error("The error screen's own test page (/dev/error)");
}

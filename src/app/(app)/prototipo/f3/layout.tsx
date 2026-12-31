import type { Metadata } from "next";
import { connection } from "next/server";

export const metadata: Metadata = {
  title: { default: "Propuesta F3", template: "%s · Propuesta F3" },
  robots: { index: false, follow: false },
};
// Drawn whole per request, as the app's pages, so it reads without scripts.
export const instant = false;

// Throwaway (docs.local/prompts/F3-plan.md): no database, no session; the proxy answers 404 in production.
export default async function PrototypeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  return children;
}

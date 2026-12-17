import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { crDay } from "@/lib/acceptance";
import { devRoutesEnabled } from "@/lib/dev-routes";
import { Guide } from "./Guide";

export const metadata: Metadata = {
  title: "Sistema de diseño",
  robots: { index: false, follow: false },
};

// Gate is read per request; blocking is fine for a dev page.
export const instant = false;

export default async function Page() {
  await connection();
  if (!devRoutesEnabled()) notFound();
  return <Guide today={crDay(new Date())} />;
}

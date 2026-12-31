import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { devRoutesEnabled } from "@/lib/dev-routes";
import { Drawings } from "./Drawings";

export const metadata: Metadata = {
  title: "Dibujos · Sistema de diseño",
  robots: { index: false, follow: false },
};

// Gate is read per request; blocking is fine for a dev page.
export const instant = false;

export default async function Page() {
  await connection();
  if (!devRoutesEnabled()) notFound();
  return <Drawings />;
}

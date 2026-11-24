import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { devRoutesEnabled } from "@/lib/dev-routes";
import { Compare } from "./Compare";

export const metadata: Metadata = {
  title: "Dev · Cycles vs web",
  robots: { index: false, follow: false },
};

// Gate is read per request; blocking is fine for a dev page.
export const instant = false;

export default async function Page() {
  await connection();
  if (!devRoutesEnabled()) notFound();
  return <Compare />;
}

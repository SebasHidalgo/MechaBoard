import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Compare } from "./Compare";

export const metadata: Metadata = {
  title: "Dev · Cycles vs web",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (process.env.ENABLE_DEV_ROUTES !== "1") notFound();
  return <Compare />;
}

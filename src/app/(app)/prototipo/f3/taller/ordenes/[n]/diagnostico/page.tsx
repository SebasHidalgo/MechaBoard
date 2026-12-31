import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { seed } from "../../../../data";
import { DeviceDiagnosis } from "./DeviceDiagnosis";

export const metadata: Metadata = { title: "Diagnóstico" };
export const instant = false;
export function generateStaticParams() {
  return seed.map((o) => ({ n: String(o.n) }));
}
export default async function Page({
  params,
}: PageProps<"/prototipo/f3/taller/ordenes/[n]/diagnostico">) {
  const n = Number((await params).n);
  if (!seed.some((o) => o.n === n)) notFound();
  return <DeviceDiagnosis n={n} />;
}

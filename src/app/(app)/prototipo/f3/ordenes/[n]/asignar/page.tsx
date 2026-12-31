import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { seed } from "../../../data";
import { Assign } from "./Assign";

export const metadata: Metadata = { title: "Asignar" };
export const instant = false;
export function generateStaticParams() {
  return seed.map((o) => ({ n: String(o.n) }));
}
export default async function Page({
  params,
}: PageProps<"/prototipo/f3/ordenes/[n]/asignar">) {
  const n = Number((await params).n);
  if (!seed.some((o) => o.n === n)) notFound();
  return <Assign n={n} />;
}

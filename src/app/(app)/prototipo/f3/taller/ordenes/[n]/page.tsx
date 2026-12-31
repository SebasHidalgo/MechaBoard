import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { otNumber, seed } from "../../../data";
import { DeviceOrder } from "./DeviceOrder";

export const instant = false;
export function generateStaticParams() {
  return seed.map((o) => ({ n: String(o.n) }));
}
type Props = PageProps<"/prototipo/f3/taller/ordenes/[n]">;
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: otNumber(Number((await params).n)) };
}
export default async function Page({ params }: Props) {
  const n = Number((await params).n);
  if (!seed.some((o) => o.n === n)) notFound();
  return <DeviceOrder n={n} />;
}

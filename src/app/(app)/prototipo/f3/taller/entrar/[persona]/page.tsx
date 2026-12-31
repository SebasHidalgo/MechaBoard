import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { people, person } from "../../../data";
import { Pin } from "./Pin";

export const metadata: Metadata = { title: "Su PIN" };
export const instant = false;
export function generateStaticParams() {
  return people.map((p) => ({ persona: p.id }));
}
export default async function Page({
  params,
}: PageProps<"/prototipo/f3/taller/entrar/[persona]">) {
  const { persona } = await params;
  if (!person(persona)) notFound();
  return <Pin id={persona} />;
}

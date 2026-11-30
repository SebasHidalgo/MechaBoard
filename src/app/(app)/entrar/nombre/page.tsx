import type { Metadata } from "next";
import { connection } from "next/server";
import { safeNext } from "@/server/auth/rules";
import { newFormToken } from "@/server/actions/once";
import { NameForm } from "./NameForm";

export const metadata: Metadata = {
  title: "Su nombre",
  robots: { index: false },
};
export const instant = false;

// First sign-in with an email code: Google gives the name, the code does not.
export default async function Page({
  searchParams,
}: PageProps<"/entrar/nombre">) {
  await connection();
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  return <NameForm formToken={newFormToken()} next={next} />;
}

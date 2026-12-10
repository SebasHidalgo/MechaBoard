import type { Metadata } from "next";
import { connection } from "next/server";
import { carriedAnswer } from "@/server/actions/carry";
import { nextParam } from "@/server/auth/rules";
import { Registration } from "../Registration";

export const metadata: Metadata = {
  title: "Abrir su taller",
  robots: { index: false, follow: false },
};
export const instant = false;

// The link in a shop invitation's email (R3): it works signed out too.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/registro/[token]">) {
  await connection();
  const [{ token }, query] = await Promise.all([params, searchParams]);
  return (
    <Registration
      token={token}
      next={nextParam(query.next)}
      otherGoogle={query.error === "otro-correo"}
      answer={await carriedAnswer(query)}
    />
  );
}

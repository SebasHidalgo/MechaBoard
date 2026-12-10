import type { Metadata } from "next";
import { connection } from "next/server";
import { carriedAnswer } from "@/server/actions/carry";
import { nextParam } from "@/server/auth/rules";
import { Registration } from "./Registration";

export const metadata: Metadata = {
  title: "Abrir su taller",
  robots: { index: false, follow: false },
};
export const instant = false;

// Without the link: the signed-in person's own open invitation, found by their verified address (amendment 4).
export default async function Page({ searchParams }: PageProps<"/registro">) {
  await connection();
  const query = await searchParams;
  return (
    <Registration
      token={null}
      next={nextParam(query.next)}
      answer={await carriedAnswer(query)}
    />
  );
}

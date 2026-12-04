import type { Metadata } from "next";
import { connection } from "next/server";
import { Registration } from "./Registration";

export const metadata: Metadata = {
  title: "Abra su taller",
  robots: { index: false, follow: false },
};
export const instant = false;

// Without the link: the signed-in person's own open invitation, found by their verified address (amendment 4).
export default async function Page() {
  await connection();
  return <Registration token={null} />;
}

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { SHOP_COOKIE, safeNext } from "@/server/auth/rules";
import { currentUser } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { nameStepElsewhere } from "@/server/modules/invitations/accept";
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
  const user = await currentUser();
  // Only on the way to a team link: anyone else would type a name that is never kept (R2).
  const elsewhere =
    user &&
    (await nameStepElsewhere(
      user,
      next,
      (await cookies()).get(SHOP_COOKIE)?.value,
    ));
  if (elsewhere) redirect(elsewhere);
  return (
    <KeptForm owner={user?.id ?? "nadie"} answer={await carriedAnswer(params)}>
      <NameForm formToken={newFormToken()} next={next} />
    </KeptForm>
  );
}

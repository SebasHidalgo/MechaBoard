import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { carriedAnswer } from "@/server/actions/carry";
import { currentUser, destinationAfterSignIn } from "@/server/auth/session";
import { safeNext } from "@/server/auth/rules";
import { newFormToken } from "@/server/actions/once";
import { SignIn } from "./SignIn";

export const metadata: Metadata = {
  title: "Entrar",
  robots: { index: false, follow: false },
};

// Reads the session per request.
export const instant = false;

export default async function Page({ searchParams }: PageProps<"/entrar">) {
  await connection();
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  const user = await currentUser();
  if (user) redirect(await destinationAfterSignIn(user, next));
  return (
    <KeptForm owner="nadie" answer={await carriedAnswer(params)} ask={false}>
      <SignIn
        formToken={newFormToken()}
        next={next}
        googleFailed={params.error === "google"}
        noAccount={params.error === "sin-cuenta"}
        noInvitation={params.error === "sin-invitacion"}
        codeExpired={params.codigo === "vencido"}
      />
    </KeptForm>
  );
}

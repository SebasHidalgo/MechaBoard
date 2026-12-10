import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { carriedAnswer } from "@/server/actions/carry";
import {
  CODE_COOKIE,
  FULL_HOUR,
  RESEND_AFTER,
  heldCode,
  resendWait,
} from "@/server/auth/code-step";
import { maskEmail } from "@/lib/email-mask";
import { safeNext } from "@/server/auth/rules";
import { currentUser, destinationAfterSignIn } from "@/server/auth/session";
import { newFormToken } from "@/server/actions/once";
import { CodeStep } from "./CodeStep";

export const metadata: Metadata = {
  title: "Código de entrada",
  robots: { index: false, follow: false },
};
export const instant = false;

// Its own page, so a reload keeps it; the address comes from the code step's cookie.
export default async function Page({
  searchParams,
}: PageProps<"/entrar/codigo">) {
  await connection();
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  const user = await currentUser();
  if (user) redirect(await destinationAfterSignIn(user, next));
  const held = heldCode((await cookies()).get(CODE_COOKIE)?.value);
  if (!held)
    redirect(
      next === "/app" ? "/entrar" : `/entrar?next=${encodeURIComponent(next)}`,
    );
  return (
    <KeptForm
      owner="nadie"
      answer={await carriedAnswer(params)}
      keep={false}
      ask={false}
    >
      <CodeStep
        formToken={newFormToken()}
        resent={params.reenviado === "1"}
        used={params.codigo === "usado"}
        full={params.limite === "1" ? FULL_HOUR : null}
        email={held.masked ? maskEmail(held.email) : held.email}
        fromInvitation={held.masked === true}
        next={next}
        resendIn={resendWait(held.sentAt)}
        resendAfter={RESEND_AFTER}
      />
    </KeptForm>
  );
}

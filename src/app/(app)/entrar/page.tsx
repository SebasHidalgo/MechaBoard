import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentUser, destinationAfterSignIn } from "@/server/auth/session";
import { safeNext } from "@/server/auth/rules";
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
    <>
      <h1 className="font-display text-[2rem] leading-none font-black tracking-tight">
        Entrar
      </h1>
      <p className="mt-2 text-ink-muted">
        Con su correo o con Google. Si es su primera vez, así también crea su
        cuenta.
      </p>
      <SignIn next={next} googleFailed={params.error === "google"} />
    </>
  );
}

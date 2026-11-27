import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { MAX_OWNED_SHOPS } from "@/server/auth/rules";
import { roleLabel } from "@/shared/roles";
import { currentUser } from "@/server/auth/session";
import {
  INVITATION_PROBLEMS,
  InvitationError,
  boundTo,
  invitationByToken,
} from "@/server/modules/invitations/accept";
import { profileOf } from "@/server/modules/people/profile";
import { describeInvitation } from "@/server/modules/shops/messages";
import { NameFirst } from "../../Detour";
import { acceptAction } from "../actions";

export const metadata: Metadata = {
  title: "Invitación",
  robots: { index: false },
};
export const instant = false;

// The link an owner shared: signed out, it comes back here after sign-in; then the shop and the
// role, and one button. Every way a link can fail is said in plain words.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/invitacion/[token]">) {
  await connection();
  const { token } = await params;
  const path = `/invitacion/${encodeURIComponent(token)}`;
  const user = await currentUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(path)}`);
  const me = await profileOf(user.id);
  if (!me) return <NameFirst next={path} />;
  const name = me.name;

  const { error } = await searchParams;
  const known = (r: unknown): r is InvitationError["reason"] =>
    typeof r === "string" &&
    (INVITATION_PROBLEMS as readonly string[]).includes(r);
  // A refusal that closes the door hides the form; a passing failure shows next to it.
  let problem: string | null = known(error)
    ? describeInvitation(error)
    : error === "limit"
      ? `Usted ya tiene ${MAX_OWNED_SHOPS} talleres a su nombre, el máximo por ahora, así que no puede aceptar como dueño.`
      : null;
  const retry = error === "error";
  let offer: { shopName: string; role: string } | null = null;
  try {
    const i = await invitationByToken(token);
    if (!boundTo(i.email, user.email))
      problem = describeInvitation("wrong_account");
    offer = { shopName: i.shopName, role: roleLabel(i.role, me.roleForm) };
  } catch (e) {
    if (!(e instanceof InvitationError)) throw e;
    problem = describeInvitation(e.reason);
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-4 py-10">
      <article className="relative w-full max-w-md rounded-panel border-3 border-border-strong bg-surface-raised px-5 pt-9 pb-6 sm:px-7">
        <span
          aria-hidden="true"
          className="absolute top-3 left-1/2 size-4 -translate-x-1/2 rounded-full border-3 border-border-strong bg-surface"
        />
        <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
          Invitación · {brand.name}
        </p>
        {offer && !problem ? (
          <>
            <h1 className="mt-2 font-display text-app-hero font-black tracking-tight text-balance font-stretch-88%">
              Entrar a {offer.shopName}
            </h1>
            <p className="mt-3 text-ink-muted">
              Le invitaron con el rol de{" "}
              <b className="text-ink">{offer.role}</b>. El taller lo verá como{" "}
              <b className="text-ink">{name}</b>.
            </p>
            <dl className="mt-5 grid grid-cols-2 gap-3 rounded-control bg-surface-sunken p-3">
              <div>
                <dt className="text-app-label text-ink-muted">Taller</dt>
                <dd className="font-bold">{offer.shopName}</dd>
              </div>
              <div>
                <dt className="text-app-label text-ink-muted">Su rol</dt>
                <dd className="font-bold">{offer.role}</dd>
              </div>
            </dl>
            {retry && (
              <p
                role="alert"
                className="mt-4 rounded-control border-2 border-danger bg-surface-raised px-3 py-2 text-app-label font-semibold text-danger"
              >
                No pudimos aceptar la invitación. Intente de nuevo.
              </p>
            )}
            <ActionForm action={acceptAction} className="mt-6 grid gap-3">
              <input type="hidden" name="token" value={token} />
              <Button type="submit" size="lg" className="w-full">
                Aceptar
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/app">Ahora no</Link>
              </Button>
            </ActionForm>
          </>
        ) : (
          <>
            <h1 className="mt-2 font-display text-app-hero font-black tracking-tight text-balance font-stretch-88%">
              {problem?.startsWith("Usted ya es parte")
                ? "Ya está adentro"
                : "Este enlace no sirve"}
            </h1>
            <p role="alert" className="mt-3 text-ink-muted">
              {problem}
            </p>
            <Button asChild size="lg" className="mt-6 w-full">
              <Link href="/app">Ir a {brand.name}</Link>
            </Button>
          </>
        )}
      </article>
    </main>
  );
}

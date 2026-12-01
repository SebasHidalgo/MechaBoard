import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AnswerToast } from "@/components/ui/toast";
import { brand } from "@/lib/brand";
import { roleLabel } from "@/shared/roles";
import { currentUser } from "@/server/auth/session";
import {
  INVITATION_PROBLEMS,
  InvitationError,
  boundTo,
  invitationByToken,
} from "@/server/modules/invitations/accept";
import { profileOf } from "@/server/modules/people/profile";
import { ERROR_ID } from "@/server/log";
import { newFormToken } from "@/server/actions/once";
import {
  BUSY,
  type InvitationReason,
  describeInvitation,
  unexpectedMessage,
} from "@/server/modules/shops/messages";
import { NameFirst } from "../../Detour";
import { acceptAction } from "../actions";

export const metadata: Metadata = {
  title: "Invitación",
  robots: { index: false },
};
export const instant = false;

// The link an owner shared; every way it can fail is said in plain words.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/invitacion/[token]">) {
  await connection();
  const { token } = await params;
  const path = `/invitacion/${encodeURIComponent(token)}`;
  const user = await currentUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(path)}`);
  // The link's offer starts with the profile's read: neither waits for the other.
  const offered = invitationByToken(user.id, token).then(
    (i) => ({ i }),
    (e: unknown) => ({ e }),
  );
  const me = await profileOf(user.id);
  if (!me) return <NameFirst next={path} />;
  const name = me.name;

  const { error, codigo } = await searchParams;
  // Why the link did not let the person in, as a reason code; the words come from it.
  const known = (r: unknown): r is InvitationReason =>
    r === "limit" ||
    (typeof r === "string" &&
      (INVITATION_PROBLEMS as readonly string[]).includes(r));
  let reason: InvitationReason | null = known(error) ? error : null;
  // An unexpected failure (with its log line's code) or a busy shop keeps the offer; a retry works.
  const failed =
    error === "error"
      ? typeof codigo === "string" && ERROR_ID.test(codigo)
        ? unexpectedMessage(codigo)
        : "No pudimos aceptar la invitación. Intente de nuevo."
      : error === "busy"
        ? BUSY
        : null;
  let offer: { shopName: string; role: string } | null = null;
  const found = await offered;
  if ("i" in found) {
    const { i } = found;
    if (!boundTo(i.email, user.email)) reason = "wrong_account";
    offer = { shopName: i.shopName, role: roleLabel(i.role, me.roleForm) };
  } else {
    const { e } = found;
    if (!(e instanceof InvitationError)) throw e;
    // A shop gone mid-accept took its invitations: the accept action's reason explains it better.
    reason =
      reason === "shop_gone" && e.reason === "not_found" ? reason : e.reason;
  }
  const said = reason ? describeInvitation(reason) : null;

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
        {offer && !said ? (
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
            {failed && (
              <AnswerToast
                variant={error === "busy" ? "warning" : "error"}
                text={failed}
                id="invitacion"
              />
            )}
            <ActionForm action={acceptAction} className="mt-6 grid gap-3">
              <input type="hidden" name="formToken" value={newFormToken()} />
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
              {said?.title}
            </h1>
            <Notice tone="warning" className="mt-4">
              {said?.message}
            </Notice>
            <Button asChild size="lg" className="mt-6 w-full">
              <Link href="/app">Ir a {brand.name}</Link>
            </Button>
          </>
        )}
      </article>
    </main>
  );
}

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
import { SIGN_OUT } from "@/shared/paths";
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
import { AuthFrame } from "../../AuthFrame";
import { NameFirst } from "../../Detour";
import { acceptAction } from "../actions";
import { carriedAnswer } from "@/server/actions/carry";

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

  const query = await searchParams;
  const { error, codigo } = query;
  const answer = await carriedAnswer(query);
  // Why the link did not let the person in, as a reason code; the words come from it.
  const known = (r: unknown): r is InvitationReason =>
    typeof r === "string" &&
    (INVITATION_PROBLEMS as readonly string[]).includes(r);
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
    offer = { shopName: i.shopName, role: roleLabel(i.role, me?.roleForm) };
  } else {
    const { e } = found;
    if (!(e instanceof InvitationError)) throw e;
    // A shop gone mid-accept took its invitations: the accept action's reason explains it better.
    reason =
      reason === "shop_gone" && e.reason === "not_found" ? reason : e.reason;
  }
  const said = reason ? describeInvitation(reason) : null;
  // The name only for a link the person can take; an unusable one says why first.
  if (!me && !said) return <NameFirst next={path} />;

  // One per render: the same answer after a second try is a new toast, not the one already closed.
  const formToken = newFormToken();
  if (offer && !said && me)
    return (
      <AuthFrame
        scene={{
          step: "crear",
          name: offer.shopName,
          where: `Le invitan como ${offer.role}`,
          still: true,
        }}
        title={`Entrar a ${offer.shopName}`}
        lead={
          <p>
            Le invitaron con el rol de <b className="text-ink">{offer.role}</b>.
            En el taller aparecerá como <b className="text-ink">{me.name}</b>.
          </p>
        }
      >
        {failed && (
          <AnswerToast
            variant={error === "busy" ? "warning" : "error"}
            text={failed}
            id="invitacion"
            stamp={formToken}
            from={["error", "codigo"]}
          />
        )}
        <ActionForm
          action={acceptAction}
          answer={answer}
          className="grid gap-3"
        >
          <input type="hidden" name="formToken" value={formToken} />
          <input type="hidden" name="token" value={token} />
          <Button type="submit" size="lg" className="w-full">
            Aceptar y entrar
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/app">Ahora no</Link>
          </Button>
        </ActionForm>
      </AuthFrame>
    );
  return (
    <AuthFrame scene={{ step: "aviso" }} title={said?.title ?? ""}>
      <Notice tone="warning" className="mb-5">
        {said?.message}
      </Notice>
      {reason === "wrong_account" ? (
        <div className="grid gap-3">
          {/* Signing out keeps this link: the right address signs in and lands back here. */}
          <form action={SIGN_OUT} method="post">
            <input type="hidden" name="next" value={path} />
            <Button type="submit" size="lg" className="w-full">
              Entrar con otro correo
            </Button>
          </form>
          <p className="text-app-label text-ink-muted">
            Esto cierra la sesión. Al entrar con el otro correo, usted vuelve a
            esta invitación.
          </p>
          <Button asChild variant="ghost" size="sm">
            <Link href="/app">Seguir con esta cuenta</Link>
          </Button>
        </div>
      ) : (
        <Button asChild size="lg" className="w-full">
          <Link href="/app">Ir a {brand.name}</Link>
        </Button>
      )}
    </AuthFrame>
  );
}

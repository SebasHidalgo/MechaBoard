import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { carriedAnswer } from "@/server/actions/carry";
import { roleLabel, roleName } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { newFormToken } from "@/server/actions/once";
import { ROLES, can } from "@/shared/permissions";
import { listMembershipEvents, listTeam } from "@/server/modules/shops/members";
import { PageHeader } from "@/components/ui/page-header";
import { HistoryList } from "./history";
import { InvitationRow } from "./_components/InvitationRow";
import { InvitePanel } from "./_components/InvitePanel";
import { MemberRow } from "./_components/MemberRow";
import { Notice } from "@/components/ui/notice";
import { ShopShown } from "@/components/session-guard";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { liveSince, topics } from "@/shared/live";

export const metadata: Metadata = {
  title: "Equipo",
  robots: { index: false },
};
export const instant = false;

const day = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "long",
  timeZone: "America/Costa_Rica",
});
// For owners and admins; every action re-checks the permission on the server too.
export default async function Page({
  searchParams,
}: PageProps<"/app/ajustes/equipo">) {
  await connection();
  const since = liveSince();
  const { ctx, active } = await requireShopSession();
  const answer = await carriedAnswer(await searchParams);
  if (!can(ctx.role, { action: "viewTeam" }))
    return (
      <>
        <ShopShown shopId={ctx.shopId} />
        <Refused />
      </>
    );
  const team = await listTeam(ctx);
  const me = team.me;
  const events = can(me.role, { action: "readAudit" })
    ? await listMembershipEvents(ctx, { size: 3 })
    : null;
  // From the least power to the most; the select starts empty (docs/forms.md, "Empty means empty").
  const inviteOptions = [...ROLES]
    .reverse()
    .filter((r) => can(me.role, { action: "invite", role: r }))
    .map((r) => ({ value: r, label: roleName(r) }));

  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Invitations accepted, sent or revoked, roles changed, people removed (docs/realtime.md). */}
      <LiveRefresh topic={topics.team(ctx.shopId)} since={since} />
      <PageHeader
        back={{ href: "/app/ajustes", label: "Ajustes" }}
        title="Equipo"
        lead={
          <>
            <span className="numeric">{team.members.length}</span>{" "}
            {team.members.length === 1 ? "persona" : "personas"} en el taller.
          </>
        }
      />

      {/* Wide screens: the lists on the left, inviting beside them; phones read them in this order. */}
      <div className="grid items-start gap-8 md:gap-10 lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-[auto_auto_1fr]">
        <section aria-labelledby="members-title" className="grid min-w-0 gap-3">
          <Head
            id="members-title"
            title="Personas"
            count={team.members.length}
          />
          <div className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
            <div
              aria-hidden="true"
              className="hidden border-b-2 border-border-strong bg-surface-paper px-4 py-2.5 text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase md:grid md:grid-cols-[minmax(0,1fr)_13rem_5.5rem] md:gap-4"
            >
              <span>Persona</span>
              <span>Rol</span>
              <span />
            </div>
            <LiveRows>
              <ul
                aria-labelledby="members-title"
                className="divide-y-2 divide-border-subtle"
              >
                {team.members.map((m) => {
                  const self = m.profileId === me.profileId;
                  // A sole owner cannot step down (the shop would lose its owner): no select at all.
                  const soleOwner =
                    self && me.role === "owner" && team.owners === 1;
                  const options = soleOwner
                    ? []
                    : ROLES.filter(
                        (r) =>
                          r !== m.role &&
                          can(me.role, {
                            action: "changeRole",
                            target: m.role,
                            to: r,
                            self,
                          }),
                      ).map((r) => ({
                        value: r,
                        label: roleLabel(r, m.roleForm),
                      }));
                  const canRemove = can(me.role, {
                    action: "removeMember",
                    target: m.role,
                    self,
                  });
                  return (
                    <MemberRow
                      key={m.id}
                      shopId={ctx.shopId}
                      membershipId={m.id}
                      profileId={m.profileId}
                      name={m.name}
                      role={m.role}
                      roleLabel={roleLabel(m.role, m.roleForm)}
                      options={options}
                      canRemove={canRemove}
                      self={self}
                      phone={m.phone}
                      email={m.email}
                    />
                  );
                })}
              </ul>
            </LiveRows>
          </div>
        </section>

        {inviteOptions.length > 0 && (
          <section
            aria-labelledby="invite-title"
            className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised lg:col-start-2 lg:row-span-3 lg:row-start-1"
          >
            <div className="surface-inverse bg-surface-inverse px-5 py-4">
              <h2
                id="invite-title"
                className="font-display text-app-title font-extrabold text-ink-inverse"
              >
                Invitar a alguien
              </h2>
            </div>
            <div className="grid gap-4 p-5">
              <p className="text-app-label text-ink-muted">
                Por correo, solo esa persona puede aceptar. Por enlace, usted lo
                manda por WhatsApp y la primera persona que lo abra entra con el
                rol que usted eligió.
              </p>
              <KeptForm
                owner={`${ctx.profileId}:${ctx.shopId}`}
                answer={answer}
              >
                <InvitePanel
                  formToken={newFormToken()}
                  options={inviteOptions}
                  shopName={active.shopName}
                  shopId={ctx.shopId}
                />
              </KeptForm>
            </div>
          </section>
        )}

        <section aria-labelledby="pending-title" className="grid min-w-0 gap-3">
          <Head
            id="pending-title"
            title="Invitaciones pendientes"
            count={team.invitations.length}
          />
          <LiveRows>
            {team.invitations.length === 0 ? (
              <Notice>No hay invitaciones esperando respuesta.</Notice>
            ) : (
              <ul className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                {team.invitations.map((i) => (
                  <InvitationRow
                    key={i.id}
                    formToken={newFormToken()}
                    shopId={ctx.shopId}
                    invitationId={i.id}
                    roleLabel={roleName(i.role)}
                    email={i.email}
                    emailFailed={i.emailFailed}
                    detail={`${i.email ? "Por correo" : "Por enlace"} · invitó ${i.invitedByName ?? "alguien que ya no está"} · vence el ${day.format(i.expiresAt)}`}
                    canRevoke={can(me.role, {
                      action: "revokeInvitation",
                      role: i.role,
                    })}
                  />
                ))}
              </ul>
            )}
          </LiveRows>
        </section>

        {events && (
          <section
            aria-labelledby="history-title"
            className="grid min-w-0 gap-3"
          >
            <Head id="history-title" title="Historial" />
            <HistoryList events={events.events} Day="h3" team />
            {events.total > events.events.length && (
              <Button
                asChild
                variant="outline"
                className="w-full sm:w-auto sm:justify-self-start"
              >
                <Link href="/app/ajustes/equipo/historial">
                  Ver todo el historial
                </Link>
              </Button>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

// A list's heading, with how many it holds.
function Head({
  id,
  title,
  count,
}: {
  id: string;
  title: string;
  count?: number;
}) {
  return (
    <div className="flex items-center gap-3">
      <h2 id={id} className="font-display text-app-title font-extrabold">
        {title}
      </h2>
      {count !== undefined && (
        <span
          aria-hidden="true"
          className="grid h-7 min-w-7 place-items-center rounded-pill border-2 border-border-strong bg-surface-paper px-2 numeric text-app-label font-bold"
        >
          {count}
        </span>
      )}
    </div>
  );
}
// Reception and mechanics: no team. Leaving the shop is in Ajustes, for every role.
function Refused() {
  return (
    <div className="mx-auto grid max-w-md gap-4 rounded-panel border-2 border-border-strong bg-surface-raised p-5">
      <h1 className="font-display text-app-hero font-extrabold">
        Esta sección es para los roles Dueño y Administración
      </h1>
      <Notice tone="warning">
        Su rol en este taller no incluye manejar al equipo. Si cree que es un
        error, pídale a la persona dueña del taller que revise su rol.
      </Notice>
      <Button asChild size="lg">
        <Link href="/app/ajustes">Volver a Ajustes</Link>
      </Button>
    </div>
  );
}

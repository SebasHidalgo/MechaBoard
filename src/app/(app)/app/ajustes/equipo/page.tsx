import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { connection } from "next/server";
import { roleLabel, roleName } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { newFormToken } from "@/server/actions/once";
import { ROLES, can } from "@/shared/permissions";
import { listMembershipEvents, listTeam } from "@/server/modules/shops/members";
import { BackLink } from "@/components/ui/back-link";
import { HistoryList } from "./history";
import { InvitationRow } from "./_components/InvitationRow";
import { InvitePanel } from "./_components/InvitePanel";
import { MemberRow } from "./_components/MemberRow";
import { Notice } from "@/components/ui/notice";
import { ShopShown } from "@/components/session-guard";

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
export default async function Page() {
  await connection();
  const { ctx, active } = await requireShopSession();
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
  // From the least power to the most: a hurried invite starts at Mecánico, never at Dueño.
  const inviteOptions = [...ROLES]
    .reverse()
    .filter((r) => can(me.role, { action: "invite", role: r }))
    .map((r) => ({ value: r, label: roleName(r) }));

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-8">
      <ShopShown shopId={ctx.shopId} />
      <header>
        <BackLink href="/app/ajustes">Ajustes</BackLink>
        <h1 className="mt-3 font-display text-app-hero font-black font-stretch-88%">
          Equipo
        </h1>
        <p className="mt-2 text-ink-muted">
          <span className="numeric">{team.members.length}</span>{" "}
          {team.members.length === 1 ? "persona" : "personas"} en el taller.
        </p>
      </header>

      <section aria-labelledby="members-title" className="grid gap-3">
        <h2
          id="members-title"
          className="font-display text-app-title font-black font-stretch-88%"
        >
          Personas
        </h2>
        <ul
          aria-labelledby="members-title"
          className="divide-y-2 divide-border-subtle rounded-panel border-3 border-border-strong bg-surface-raised"
        >
          {team.members.map((m) => {
            const self = m.profileId === me.profileId;
            // A sole owner cannot step down (the shop would lose its owner): no select at all.
            const soleOwner = self && me.role === "owner" && team.owners === 1;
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
                ).map((r) => ({ value: r, label: roleLabel(r, m.roleForm) }));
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
      </section>

      {inviteOptions.length > 0 && (
        <section
          aria-labelledby="invite-title"
          className="grid gap-3 rounded-panel border-3 border-border-strong bg-surface-sunken p-4"
        >
          <h2
            id="invite-title"
            className="font-display text-app-title font-black font-stretch-88%"
          >
            Invitar a alguien
          </h2>
          <p className="text-app-label text-ink-muted">
            Por correo, solo esa persona puede aceptar. Por enlace, usted lo
            manda por WhatsApp y la primera persona que lo abra entra con el rol
            que usted eligió.
          </p>
          <InvitePanel
            formToken={newFormToken()}
            options={inviteOptions}
            shopName={active.shopName}
            shopId={ctx.shopId}
          />
        </section>
      )}

      <section aria-labelledby="pending-title" className="grid gap-3">
        <h2
          id="pending-title"
          className="font-display text-app-title font-black font-stretch-88%"
        >
          Invitaciones pendientes
        </h2>
        {team.invitations.length === 0 ? (
          <Notice>No hay invitaciones esperando respuesta.</Notice>
        ) : (
          <ul className="divide-y-2 divide-border-subtle rounded-panel border-3 border-border-strong bg-surface-raised">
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
      </section>

      {events && (
        <section aria-labelledby="history-title" className="grid gap-3">
          <h2
            id="history-title"
            className="font-display text-app-title font-black font-stretch-88%"
          >
            Historial
          </h2>
          <HistoryList events={events.events} Day="h3" />
          {events.total > events.events.length && (
            <Button asChild variant="outline" className="justify-self-start">
              <Link href="/app/ajustes/equipo/historial">
                Ver todo el historial
              </Link>
            </Button>
          )}
        </section>
      )}
    </div>
  );
}

// Reception and mechanics: no team. Leaving the shop is in Ajustes, for every role.
function Refused() {
  return (
    <div className="mx-auto grid max-w-md gap-4 rounded-panel border-3 border-border-strong bg-surface-raised p-5">
      <h1 className="font-display text-app-hero font-black font-stretch-88%">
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

import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { connection } from "next/server";
import { roleLabel } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { newFormToken } from "@/server/actions/once";
import { ROLES, can } from "@/shared/permissions";
import { listMembershipEvents, listTeam } from "@/server/modules/shops/members";
import { BackToSettings } from "../BackToSettings";
import { HistoryList } from "./history";
import { InvitationRow } from "./_components/InvitationRow";
import { InvitePanel } from "./_components/InvitePanel";
import { MemberRow } from "./_components/MemberRow";

export const metadata: Metadata = {
  title: "Equipo",
  robots: { index: false },
};
export const instant = false;

const day = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "long",
  timeZone: "America/Costa_Rica",
});
// The people of the shop, for owners and admins. Opening the URL with another role gets a refusal,
// not the page; every action re-checks the permission on the server besides.
export default async function Page() {
  await connection();
  const { ctx, active } = await requireShopSession();
  if (!can(ctx.role, { action: "viewTeam" })) return <Refused />;
  const team = await listTeam(ctx);
  const me = team.me;
  const events = can(me.role, { action: "readAudit" })
    ? await listMembershipEvents(ctx, { size: 3 })
    : null;
  const inviteOptions = ROLES.filter((r) =>
    can(me.role, { action: "invite", role: r }),
  ).map((r) => ({ value: r, label: roleLabel(r) }));

  return (
    <div className="grid gap-8">
      <header>
        <BackToSettings />
        <p className="mt-4 text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
          {active.shopName}
        </p>
        <h1 className="mt-1 font-display text-app-hero font-black font-stretch-88%">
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
        <ul aria-labelledby="members-title" className="grid gap-2">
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
                ).map((r) => ({ value: r, label: roleLabel(r) }));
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
            Por correo, la invitación llega a esa persona y solo esa cuenta
            puede aceptarla. Por enlace, usted lo comparte por WhatsApp o lo
            copia, y quien lo abra entra con el rol que elija.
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
          <p className="text-ink-muted">No hay enlaces esperando respuesta.</p>
        ) : (
          <ul className="grid gap-2">
            {team.invitations.map((i) => (
              <InvitationRow
                key={i.id}
                formToken={newFormToken()}
                shopId={ctx.shopId}
                invitationId={i.id}
                roleLabel={roleLabel(i.role)}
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
          <HistoryList events={events.events} />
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
      <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
        Sin acceso
      </p>
      <h1 className="font-display text-app-hero font-black font-stretch-88%">
        Esta sección es del dueño y de la administración
      </h1>
      <p className="text-ink-muted">
        Su rol en este taller no incluye manejar al equipo. Si cree que es un
        error, pídale al dueño que revise su rol.
      </p>
      <Button asChild size="lg">
        <Link href="/app/ajustes">Volver a Ajustes</Link>
      </Button>
    </div>
  );
}

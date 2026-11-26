import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { connection } from "next/server";
import { brand } from "@/lib/brand";
import { roleLabel } from "@/server/auth/rules";
import { requireShopSession } from "@/server/auth/session";
import { withShop } from "@/server/db";
import { ROLES, can } from "@/server/db/permissions";
import { listMembershipEvents, listTeam } from "@/server/modules/shops/members";
import {
  HandOver,
  InvitePanel,
  LeaveShop,
  MemberActions,
  RevokeButton,
} from "./Team";

export const metadata: Metadata = {
  title: "Equipo",
  robots: { index: false },
};
export const instant = false;

const when = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Costa_Rica",
});
const day = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "long",
  timeZone: "America/Costa_Rica",
});
const label = roleLabel;

// The people of the shop, for owners and admins. Opening the URL with another role gets a refusal,
// not the page; every action re-checks the permission on the server besides.
export default async function Page() {
  await connection();
  const { ctx } = await requireShopSession();
  // Everyone may leave; the rest of the page is for owners and admins.
  if (!can(ctx.role, { action: "viewTeam" })) return <Refused />;
  const team = await listTeam(ctx);
  const me = team.me;
  const [shop, events] = await Promise.all([
    withShop(ctx, (db) =>
      db.shop.findUniqueOrThrow({
        where: { id: ctx.shopId },
        select: { name: true },
      }),
    ),
    can(me.role, { action: "readAudit" }) ? listMembershipEvents(ctx) : null,
  ]);
  const inviteOptions = ROLES.filter((r) =>
    can(me.role, { action: "invite", role: r }),
  ).map((r) => ({ value: r, label: label(r) }));
  const others = team.members.filter((m) => m.profileId !== me.profileId);

  return (
    <div className="grid gap-8">
      <header>
        <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
          {shop.name}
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
                ).map((r) => ({ value: r, label: label(r) }));
            const canRemove = can(me.role, {
              action: "removeMember",
              target: m.role,
              self,
            });
            return (
              <li
                key={m.id}
                className="grid gap-3 rounded-panel border-3 border-border-strong bg-surface-raised p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
              >
                <div className="min-w-0">
                  <p className="truncate font-display text-app-title font-black font-stretch-88%">
                    {m.name}
                    {self && (
                      <span className="ml-2 font-sans text-app-label font-semibold text-ink-muted">
                        (usted)
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-app-label font-semibold text-ink-muted">
                    {label(m.role, m.roleForm)}
                  </p>
                </div>
                <MemberActions
                  membershipId={m.id}
                  name={m.name}
                  role={m.role}
                  roleLabel={label(m.role, m.roleForm)}
                  options={options}
                  canRemove={canRemove}
                />
              </li>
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
            El enlace se comparte por WhatsApp o se copia. Quien lo abra entra
            al taller con el rol que usted elija.
          </p>
          <InvitePanel
            options={inviteOptions}
            shopName={shop.name}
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
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-control border-2 border-border-strong bg-surface-raised p-3"
              >
                <div>
                  <p className="font-bold">{label(i.role)}</p>
                  <p className="text-app-label text-ink-muted">
                    Invitó {i.invitedByName ?? "alguien que ya no está"} · vence
                    el {day.format(i.expiresAt)}
                  </p>
                </div>
                {can(me.role, { action: "revokeInvitation", role: i.role }) && (
                  <RevokeButton invitationId={i.id} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {me.role === "owner" && (
        <section
          aria-labelledby="handover-title"
          className="grid gap-3 rounded-panel border-3 border-border-strong bg-surface-raised p-4"
        >
          <h2
            id="handover-title"
            className="font-display text-app-title font-black font-stretch-88%"
          >
            Traspasar el taller
          </h2>
          <p className="text-app-label text-ink-muted">
            Otra persona pasa a ser dueña y usted se queda con un rol menor.
          </p>
          <HandOver
            members={others.map((m) => ({
              membershipId: m.id,
              name: m.name,
            }))}
            stayOptions={ROLES.filter((r) =>
              can(me.role, {
                action: "handOver",
                target: "mechanic",
                stayAs: r,
              }),
            ).map((r) => ({ value: r, label: label(r) }))}
          />
        </section>
      )}

      <section aria-labelledby="leave-title" className="grid gap-3">
        <h2
          id="leave-title"
          className="font-display text-app-title font-black font-stretch-88%"
        >
          Salir
        </h2>
        <LeaveShop lastOwner={me.role === "owner" && team.owners === 1} />
      </section>

      {events && (
        <section aria-labelledby="history-title" className="grid gap-3">
          <h2
            id="history-title"
            className="font-display text-app-title font-black font-stretch-88%"
          >
            Historial
          </h2>
          <ol className="grid gap-1 border-l-4 border-border-strong pl-4">
            {events.map((e) => (
              <li key={e.id} className="py-1.5">
                <p>{describeEvent(e)}</p>
                <p className="numeric text-app-meta text-ink-muted">
                  {when.format(e.createdAt)}
                </p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

// Reception and mechanics: no team, but the way out of the shop is theirs too.
function Refused() {
  return (
    <div className="mx-auto grid max-w-md gap-8">
      <div className="grid gap-4 rounded-panel border-3 border-border-strong bg-surface-raised p-5">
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
          <Link href="/app">Volver al inicio</Link>
        </Button>
      </div>
      <section aria-labelledby="leave-title" className="grid gap-3">
        <h2
          id="leave-title"
          className="font-display text-app-title font-black font-stretch-88%"
        >
          Salir
        </h2>
        <LeaveShop lastOwner={false} />
      </section>
    </div>
  );
}

type Event = Awaited<ReturnType<typeof listMembershipEvents>>[number];

// The trail in plain Spanish. People who left the shop have no visible name any more; a change
// made outside the app (onboarding, support) has no actor and reads as the product's.
function describeEvent(e: Event) {
  const gone = "alguien que ya no está";
  const actor = e.actorName ?? (e.actorId ? gone : brand.name);
  const subject = e.subjectName ?? gone;
  const to = e.toRole ? label(e.toRole) : "";
  const from = e.fromRole ? label(e.fromRole) : "";
  const self = e.actorId !== null && e.actorId === e.subjectId;
  switch (e.action) {
    case "member.added":
      return self
        ? `${actor} entró al taller como ${to}.`
        : `${actor} agregó a ${subject} como ${to}.`;
    case "member.role_changed":
      return self
        ? `${actor} pasó de ${from} a ${to}.`
        : `${actor} cambió a ${subject} de ${from} a ${to}.`;
    case "member.removed":
      return `${actor} quitó del taller a ${subject} (${from}).`;
    case "member.left":
      return `${subject} salió del taller (${from}).`;
    case "invitation.created":
      return `${actor} invitó a alguien como ${to}.`;
    case "invitation.accepted":
      return `${actor} aceptó una invitación como ${to}.`;
    case "invitation.revoked":
      return `${actor} revocó una invitación de ${to}.`;
    default:
      return e.action;
  }
}

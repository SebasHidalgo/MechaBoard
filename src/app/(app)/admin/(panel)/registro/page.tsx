import type { Metadata } from "next";
import { ListChecks } from "@phosphor-icons/react/dist/ssr";
import { connection } from "next/server";
import { Email } from "@/components/ui/email";
import { PageHeader } from "@/components/ui/page-header";
import { adminSession } from "@/server/modules/admin/access";
import {
  ADMIN_LISTS,
  adminLog,
  type AdminLogEntry,
} from "@/server/modules/admin/invitations";
import { Empty, Facts, hour, longDay } from "../parts";
import { TrailText } from "@/components/ui/trail-text";
import { linked } from "@/lib/line";

export const metadata: Metadata = {
  title: "Registro",
};

export const instant = false;

// The address in full from the invitation while it exists; after, the log's own masked one (/privacidad).
function sentence(e: AdminLogEntry) {
  const who = e.actorName ?? "Alguien que ya no está";
  const address = e.email ?? e.emailMasked;
  const to = address ? <Email address={address} /> : "un correo";
  // Its shop links to the row Administración lists: Talleres once open, else the invitation's.
  const href = e.shopId
    ? `/admin/talleres#taller-${e.shopId}`
    : e.invitationListed
      ? `/admin/invitaciones#invitacion-${e.invitationId}`
      : null;
  const shop = e.shopName ? (
    <TrailText line={[linked(e.shopName, href)]} />
  ) : (
    "un taller"
  );
  switch (e.action) {
    case "invitation.created":
      return (
        <>
          {who} escribió una invitación a {to} para abrir {shop}.
        </>
      );
    case "invitation.sent":
      return (
        <>
          {who} mandó la invitación a {to} para abrir {shop}.
        </>
      );
    case "invitation.resent":
      return (
        <>
          {who} mandó otra vez la invitación a {to} ({shop}), con un enlace
          nuevo.
        </>
      );
    case "invitation.revoked":
      return (
        <>
          {who} anuló la invitación a {to} ({shop}).
        </>
      );
    case "invitation.used":
      return (
        <>
          {who} usó su invitación y abrió {shop}.
        </>
      );
  }
}

// What Administración did, as the database wrote it (amendment 6), day by day as Historial.
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const log = await adminLog(gate.ctx);
  const days = Map.groupBy(log, (e) => longDay(e.createdAt));
  return (
    <div className="grid gap-8 md:gap-10">
      <PageHeader
        title="Registro"
        lead="Cada invitación y lo que pasó con ella. Lo escribe solo la base de datos, y ninguna pantalla ni ningún rol de la aplicación lo puede cambiar ni borrar."
        aside={
          <Facts
            items={[
              {
                value: log.length,
                label: log.length === 1 ? "anotación" : "anotaciones",
                cap: ADMIN_LISTS.log,
              },
            ]}
          />
        }
      />
      {log.length ? (
        <div className="grid gap-6">
          {[...days].map(([day, list]) => (
            <section key={day} className="grid gap-2.5">
              <div className="flex items-center gap-3">
                <h2 className="text-app-label font-bold text-ink-muted first-letter:uppercase">
                  {day}
                </h2>
                <span
                  aria-hidden="true"
                  className="h-0.5 flex-1 bg-border-subtle"
                />
              </div>
              <ol className="grid divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                {list.map((e) => (
                  <li
                    key={e.seq}
                    className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-3 sm:px-5"
                  >
                    <time
                      dateTime={e.createdAt.toISOString()}
                      className="justify-self-start rounded-pill border-[1.5px] border-border-subtle bg-surface-paper px-2 py-0.5 numeric text-app-meta font-bold whitespace-nowrap text-ink-muted"
                    >
                      {hour(e.createdAt)}
                    </time>
                    <div className="min-w-0">
                      <p className="break-words">{sentence(e)}</p>
                      {e.invitationGone && (
                        <p className="text-app-label text-ink-muted">
                          La invitación ya se borró: del correo queda solo esta
                          parte.
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      ) : (
        <Empty icon={ListChecks}>Todavía no hay nada en el registro.</Empty>
      )}
    </div>
  );
}

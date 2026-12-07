import type { Metadata } from "next";
import { connection } from "next/server";
import { Notice } from "@/components/ui/notice";
import { adminSession } from "@/server/modules/admin/access";
import {
  type AdminLogEntry,
  adminLog,
} from "@/server/modules/admin/invitations";
import { PageHead, listClass, stamp } from "../parts";

export const metadata: Metadata = {
  title: "Registro",
};

export const instant = false;

// The address in full from the invitation while it exists; after, the log's own masked one (/privacidad).
function sentence(e: AdminLogEntry) {
  const who = e.actorName ?? "Alguien que ya no está";
  const to = e.email ?? e.emailMasked ?? "un correo";
  const shop = e.shopName ?? "un taller";
  switch (e.action) {
    case "invitation.created":
      return `${who} escribió una invitación a ${to} para abrir ${shop}.`;
    case "invitation.sent":
      return `${who} mandó la invitación a ${to} para abrir ${shop}.`;
    case "invitation.resent":
      return `${who} mandó otra vez la invitación a ${to} (${shop}), con un enlace nuevo.`;
    case "invitation.revoked":
      return `${who} anuló la invitación a ${to} (${shop}).`;
    case "invitation.used":
      return `${who} usó su invitación y abrió ${shop}.`;
  }
}

// What Administración did, as the database wrote it (amendment 6).
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const log = await adminLog(gate.ctx);
  return (
    <>
      <PageHead
        title="Registro"
        lead="Cada invitación y lo que pasó con ella. Lo escribe solo la base de datos, y ninguna pantalla ni ningún rol de la aplicación lo puede cambiar ni borrar."
      />
      {log.length ? (
        <ol className={listClass}>
          {log.map((e) => (
            <li
              key={e.seq}
              className="grid gap-1 p-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6"
            >
              <p className="numeric text-app-label text-ink-muted">
                <time dateTime={e.createdAt.toISOString()}>
                  {stamp(e.createdAt)}
                </time>
              </p>
              <div className="min-w-0">
                <p className="break-words">{sentence(e)}</p>
                {e.invitationGone && (
                  <p className="text-app-label text-ink-muted">
                    La invitación ya se borró: del correo queda solo esta parte.
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <Notice>Todavía no hay nada en el registro.</Notice>
      )}
    </>
  );
}

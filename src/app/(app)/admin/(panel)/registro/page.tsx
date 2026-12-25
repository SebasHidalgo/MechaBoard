import { connection } from "next/server";
import { adminSession, adminTitle } from "@/server/modules/admin/access";
import { logTotals } from "@/server/modules/admin/catalog";
import { adminLog } from "@/server/modules/admin/invitations";
import { historySize } from "@/shared/history";
import { Log } from "./Log";
import { registroSentence } from "./sentence";

export const generateMetadata = adminTitle({
  title: "Registro",
});

export const instant = false;

// What Administración did with its invitations, as the database wrote it (amendment 6).
export default async function Page({
  searchParams,
}: PageProps<"/admin/registro">) {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const { mostrar, pagina } = await searchParams;
  const size = historySize(mostrar);
  const [log, totals] = await Promise.all([
    adminLog(gate.ctx, { page: Number.parseInt(String(pagina), 10), size }),
    logTotals(gate.ctx),
  ]);
  return (
    <Log
      here="/admin/registro"
      lead="Cada invitación y lo que pasó con ella. Lo escribe solo la base de datos, y ninguna pantalla ni ningún rol de la aplicación lo puede cambiar ni borrar."
      totals={totals}
      size={size}
      log={log}
    >
      {(e) => (
        <>
          <p>{registroSentence(e)}</p>
          {e.invitationGone && (
            <p className="text-app-label text-ink-muted">
              La invitación ya se borró: del correo queda solo esta parte.
            </p>
          )}
        </>
      )}
    </Log>
  );
}

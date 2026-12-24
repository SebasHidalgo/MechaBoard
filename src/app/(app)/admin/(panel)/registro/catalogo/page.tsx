import { connection } from "next/server";
import { adminSession, adminTitle } from "@/server/modules/admin/access";
import { catalogLog, logTotals } from "@/server/modules/admin/catalog";
import { historySize } from "@/shared/history";
import { Log } from "../Log";
import { catalogSentence } from "./sentence";

export const generateMetadata = adminTitle({
  title: "Registro del catálogo",
});

export const instant = false;

// Who answered what of the catalog, and when, as the database wrote it (docs/f2.md, "The catalog").
export default async function Page({
  searchParams,
}: PageProps<"/admin/registro/catalogo">) {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const { mostrar, pagina } = await searchParams;
  const size = historySize(mostrar);
  const [log, totals] = await Promise.all([
    catalogLog(gate.ctx, { page: Number.parseInt(String(pagina), 10), size }),
    logTotals(gate.ctx),
  ]);
  return (
    <Log
      here="/admin/registro/catalogo"
      lead="Cada respuesta sobre el catálogo: quién la dio, cuál fue y cuándo. Lo escribe solo la base de datos, y ninguna pantalla ni ningún rol de la aplicación lo puede cambiar ni borrar."
      totals={totals}
      size={size}
      log={log}
    >
      {(e) => <p>{catalogSentence(e)}</p>}
    </Log>
  );
}

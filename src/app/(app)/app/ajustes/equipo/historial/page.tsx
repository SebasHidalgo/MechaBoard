import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { requireShopSession } from "@/server/auth/session";
import { can } from "@/server/db/permissions";
import { listMembershipEvents } from "@/server/modules/shops/members";
import { HistoryList } from "../history";

export const metadata: Metadata = {
  title: "Historial del equipo",
  robots: { index: false },
};
export const instant = false;

const PAGE = 20;
const cursor = (v: string | string[] | undefined) => {
  const n = Number(typeof v === "string" ? v : NaN);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

// The whole trail, 20 at a time, newest first, paged on the server by the sequence column.
// Owners only: the page refuses the rest, and the module checks again.
export default async function Page({
  searchParams,
}: PageProps<"/app/ajustes/equipo/historial">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "readAudit" })) return <Refused />;
  const params = await searchParams;
  const before = cursor(params.anteriores);
  const after = before === undefined ? cursor(params.recientes) : undefined;
  const page = await listMembershipEvents(ctx, { take: PAGE, before, after });
  const oldest = page.events.at(-1)?.seq;
  const newest = page.events[0]?.seq;
  return (
    <div className="grid gap-6">
      <header>
        <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
          Equipo
        </p>
        <h1 className="mt-1 font-display text-app-hero font-black font-stretch-88%">
          Historial
        </h1>
        <p className="mt-2 text-ink-muted">
          Cada cambio en el equipo, cada invitación y cada cambio en los datos
          del taller, del más reciente al más antiguo, de {PAGE} en {PAGE}.
        </p>
      </header>
      <HistoryList events={page.events} />
      <nav aria-label="Páginas del historial" className="flex flex-wrap gap-2">
        {page.hasNewer && newest !== undefined && (
          <Button asChild variant="outline">
            <Link href={`/app/ajustes/equipo/historial?recientes=${newest}`}>
              Más recientes
            </Link>
          </Button>
        )}
        {page.hasOlder && oldest !== undefined && (
          <Button asChild variant="outline">
            <Link href={`/app/ajustes/equipo/historial?anteriores=${oldest}`}>
              Anteriores
            </Link>
          </Button>
        )}
        <Button asChild variant="ghost" className="ml-auto">
          <Link href="/app/ajustes/equipo">Volver al equipo</Link>
        </Button>
      </nav>
    </div>
  );
}

function Refused() {
  return (
    <div className="mx-auto grid max-w-md gap-4 rounded-panel border-3 border-border-strong bg-surface-raised p-5">
      <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
        Sin acceso
      </p>
      <h1 className="font-display text-app-hero font-black font-stretch-88%">
        El historial es del dueño
      </h1>
      <p className="text-ink-muted">
        Solo quien es dueño del taller puede leer quién cambió qué.
      </p>
      <Button asChild size="lg">
        <Link href="/app/ajustes/equipo">Volver al equipo</Link>
      </Button>
    </div>
  );
}

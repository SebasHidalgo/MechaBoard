import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { requireShopSession } from "@/server/auth/session";
import { can } from "@/shared/permissions";
import { listMembershipEvents } from "@/server/modules/shops/members";
import { HistoryList } from "../history";
import { PageSize } from "@/components/ui/page-size";
import { Notice } from "@/components/ui/notice";
import { ShopShown } from "@/components/session-guard";
import { HISTORY_CAP, HISTORY_SIZES, historySize } from "@/shared/history";

export const metadata: Metadata = {
  title: "Historial",
  robots: { index: false },
};
export const instant = false;

const HERE = "/app/ajustes/equipo/historial";
const one = (v: string | string[] | undefined) =>
  typeof v === "string" ? v : undefined;

// The module clamps ?pagina= to the pages there are, and checks the role again.
export default async function Page({
  searchParams,
}: PageProps<"/app/ajustes/equipo/historial">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "readAudit" }))
    return (
      <>
        <ShopShown shopId={ctx.shopId} />
        <Refused />
      </>
    );
  const params = await searchParams;
  const size = historySize(params.mostrar);
  const page = await listMembershipEvents(ctx, {
    page: Number.parseInt(one(params.pagina) ?? "1", 10),
    size,
  });
  const href = (n: number) =>
    `${HERE}?pagina=${n}${size === HISTORY_SIZES[0] ? "" : `&mostrar=${size}`}`;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{ href: "/app/ajustes/equipo", label: "Equipo" }}
        title="Historial"
        lead="Cada cambio en el equipo, cada invitación y cada cambio en los datos del taller, del más reciente al más antiguo."
      />
      <div className="mx-auto grid w-full max-w-4xl gap-5">
        {/* Where the list is and how many per page, above it: in view on arrival (E3). */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b-2 border-border-subtle pb-4 sm:rounded-panel sm:border-2 sm:border-border-strong sm:bg-surface-paper sm:p-3 sm:pl-4">
          {page.total > 0 && (
            <p className="self-center numeric font-semibold" aria-live="polite">
              Mostrando {page.first}–{page.last} de {page.total}
            </p>
          )}
          <div className="ml-auto">
            <PageSize size={size} sizes={HISTORY_SIZES} action={HERE} />
          </div>
        </div>
        {page.capped && (
          <Notice>
            «Todos» muestra los {HISTORY_CAP} registros más recientes. Para ver
            los anteriores, elija 20 por página.
          </Notice>
        )}
        <HistoryList
          events={page.events}
          Day="h2"
          team={can(ctx.role, { action: "viewTeam" })}
        />
        <div className="flex justify-center empty:hidden">
          <Pagination
            label="Páginas del historial"
            page={page.page}
            pages={page.pages}
            href={href}
          />
        </div>
      </div>
    </div>
  );
}
function Refused() {
  return (
    <div className="mx-auto grid max-w-md gap-4 rounded-panel border-2 border-border-strong bg-surface-raised p-5">
      <h1 className="font-display text-app-hero font-extrabold">
        El historial es para el rol Dueño
      </h1>
      <Notice tone="warning">
        Solo quienes tienen el rol Dueño pueden leer quién cambió qué.
      </Notice>
      <Button asChild size="lg">
        <Link href="/app/ajustes/equipo">Volver al equipo</Link>
      </Button>
    </div>
  );
}

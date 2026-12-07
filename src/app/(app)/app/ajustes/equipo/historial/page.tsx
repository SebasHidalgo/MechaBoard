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
import { PageSize } from "./PageSize";
import { Notice } from "@/components/ui/notice";
import { ShopShown } from "@/components/session-guard";

export const metadata: Metadata = {
  robots: { index: false },
};
export const instant = false;

const HERE = "/app/ajustes/equipo/historial";
// Rows per page, from the address (?mostrar=); anything else is the first.
const SIZES = [10, 20, 50] as const;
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
  const size = SIZES.find((n) => String(n) === one(params.mostrar)) ?? SIZES[0];
  const page = await listMembershipEvents(ctx, {
    page: Number.parseInt(one(params.pagina) ?? "1", 10),
    size,
  });
  const href = (n: number) =>
    `${HERE}?pagina=${n}${size === SIZES[0] ? "" : `&mostrar=${size}`}`;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{ href: "/app/ajustes/equipo", label: "Equipo" }}
        title="Historial"
        lead="Cada cambio en el equipo, cada invitación y cada cambio en los datos del taller, del más reciente al más antiguo."
      />
      <div className="mx-auto grid w-full max-w-4xl gap-6">
        <HistoryList events={page.events} Day="h2" />
        {/* The list's way around in one bar (a rule on phones, so the pages keep their 44 px): where it is, the pages, how many per page. */}
        <div className="grid items-center gap-x-4 gap-y-3 border-t-2 border-border-strong pt-4 sm:grid-cols-[1fr_auto] sm:rounded-panel sm:border-2 sm:bg-surface-paper sm:p-3 sm:px-4 lg:grid-cols-[1fr_auto_1fr]">
          {page.total > 0 && (
            <p className="numeric font-semibold" aria-live="polite">
              Mostrando {page.first}–{page.last} de {page.total}
            </p>
          )}
          <div className="sm:col-start-2 sm:row-start-1 sm:justify-self-end lg:col-start-3">
            <PageSize size={size} sizes={SIZES} action={HERE} />
          </div>
          <div className="empty:hidden sm:col-span-2 sm:justify-self-center lg:col-span-1 lg:col-start-2 lg:row-start-1">
            <Pagination
              label="Páginas del historial"
              page={page.page}
              pages={page.pages}
              href={href}
            />
          </div>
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

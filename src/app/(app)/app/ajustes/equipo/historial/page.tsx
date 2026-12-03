import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { BackLink } from "@/components/ui/back-link";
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
  title: "Historial del equipo",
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
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <ShopShown shopId={ctx.shopId} />
      <header>
        <BackLink href="/app/ajustes/equipo">Equipo</BackLink>
        <h1 className="mt-3 font-display text-app-hero font-black font-stretch-88%">
          Historial
        </h1>
        <p className="mt-2 text-ink-muted">
          Cada cambio en el equipo, cada invitación y cada cambio en los datos
          del taller, del más reciente al más antiguo.
        </p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-4 border-y-2 border-border-subtle py-3">
        {page.total > 0 && (
          <p className="numeric" aria-live="polite">
            Mostrando {page.first}–{page.last} de {page.total}
          </p>
        )}
        <PageSize size={size} sizes={SIZES} action={HERE} />
      </div>
      <HistoryList events={page.events} Day="h2" />
      <Pagination
        label="Páginas del historial"
        page={page.page}
        pages={page.pages}
        href={href}
      />
    </div>
  );
}

function Refused() {
  return (
    <div className="mx-auto grid max-w-md gap-4 rounded-panel border-3 border-border-strong bg-surface-raised p-5">
      <h1 className="font-display text-app-hero font-black font-stretch-88%">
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

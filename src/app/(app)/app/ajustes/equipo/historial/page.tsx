import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { requireShopSession } from "@/server/auth/session";
import { can } from "@/shared/permissions";
import { listMembershipEvents } from "@/server/modules/shops/members";
import { HistoryList } from "../history";
import { PageSize } from "./PageSize";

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

// The whole trail, newest first, in numbered pages (?pagina=, ?mostrar=). The module clamps the
// page: past the end is the last one, below 1 the first. Owners only: the page refuses the rest,
// and the module checks again.
export default async function Page({
  searchParams,
}: PageProps<"/app/ajustes/equipo/historial">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "readAudit" })) return <Refused />;
  const params = await searchParams;
  const size = SIZES.find((n) => String(n) === one(params.mostrar)) ?? SIZES[0];
  const page = await listMembershipEvents(ctx, {
    page: Number.parseInt(one(params.pagina) ?? "1", 10),
    size,
  });
  const href = (n: number) =>
    `${HERE}?pagina=${n}${size === SIZES[0] ? "" : `&mostrar=${size}`}`;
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
          del taller, del más reciente al más antiguo.
        </p>
      </header>
      <div className="flex flex-wrap items-end justify-between gap-4">
        {page.total > 0 && (
          <p className="numeric" aria-live="polite">
            Mostrando {page.first}–{page.last} de {page.total}
          </p>
        )}
        <PageSize size={size} sizes={SIZES} action={HERE} />
      </div>
      <HistoryList events={page.events} />
      <Pagination
        label="Páginas del historial"
        page={page.page}
        pages={page.pages}
        href={href}
      />
      <Button asChild variant="ghost" className="justify-self-start">
        <Link href="/app/ajustes/equipo">Volver al equipo</Link>
      </Button>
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

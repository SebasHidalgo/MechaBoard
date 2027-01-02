import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlateBadge } from "@/components/domain/plate-badge";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { ShopShown } from "@/components/session-guard";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { BOARD_HREF, DELIVERED_HREF, whenShown } from "@/lib/board";
import { plateShown } from "@/lib/customer-display";
import { orderHref, orderNumber } from "@/lib/orders";
import { requireShopSession } from "@/server/auth/session";
import { deliveredOrders } from "@/server/modules/orders/board";
import { liveSince, topics } from "@/shared/live";

export const metadata: Metadata = {
  title: "Entregadas",
  robots: { index: false },
};
export const instant = false;

// The orders that left the board (docs/f3.md, R7), the latest first, for every member; who took each is in its page.
export default async function Page({
  searchParams,
}: PageProps<"/app/ordenes/entregadas">) {
  await connection();
  const since = liveSince();
  const now = new Date();
  const { ctx } = await requireShopSession();
  const { pagina } = await searchParams;
  const list = await deliveredOrders(ctx, Number(pagina) || 1);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* One more delivered, or one reopened. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        kinds={["reception", "vehicle"]}
      />
      <PageHeader
        back={{ href: BOARD_HREF, label: "La pizarra" }}
        title="Entregadas"
        lead="Los vehículos que ya salieron del taller, del más reciente al más antiguo."
        aside={
          list.total > 0 && (
            <p className="numeric text-app-label font-bold text-ink-muted">
              {list.total === 1 ? "1 orden" : `${list.total} órdenes`}
            </p>
          )
        }
      />
      <section aria-label="Órdenes entregadas" className="grid gap-5">
        {/* Mounted while empty too: the first row that arrives is marked. */}
        <LiveRows>
          {list.orders.length ? (
            <ul className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
              {list.orders.map((o) => (
                <li key={o.id} data-live-key={o.id}>
                  <Link
                    href={orderHref(o.id)}
                    className="grid min-h-tap-lg grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken sm:px-5"
                  >
                    <span className="grid min-w-0 gap-x-6 gap-y-1.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:items-center">
                      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <PlateBadge
                          size="sm"
                          plate={plateShown(o.vehicle.plate, o.vehicle.noPlate)}
                        />
                        <span className="min-w-0 font-bold">
                          {o.vehicle.line}
                        </span>
                      </span>
                      <span className="grid min-w-0 text-app-label">
                        <span className="numeric font-semibold">
                          Entregada {whenShown(o.at, now)}
                        </span>
                        <span className="text-ink-muted">
                          <span className="numeric">
                            {orderNumber(o.number)}
                          </span>
                          {o.by && ` · La entregó ${o.by}`}
                        </span>
                      </span>
                    </span>
                    <CaretRight
                      aria-hidden="true"
                      weight="bold"
                      className="size-5 text-ink-muted"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Notice title="Todavía no se ha entregado ningún vehículo">
              Cada orden que se entrega sale de la pizarra y queda aquí para
              consulta.
            </Notice>
          )}
        </LiveRows>
        <Pagination
          label="Páginas de entregadas"
          page={list.page}
          pages={list.pages}
          href={(p) =>
            p === 1 ? DELIVERED_HREF : `${DELIVERED_HREF}?pagina=${p}`
          }
        />
      </section>
    </div>
  );
}

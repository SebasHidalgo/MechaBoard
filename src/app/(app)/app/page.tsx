import type { Metadata } from "next";
import { connection } from "next/server";
import {
  ORDER_STATE_META,
  OrderStateChip,
} from "@/components/domain/order-state-chip";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { can } from "@/shared/permissions";
import { cantonLabel } from "@/lib/costa-rica";
import { roleLabel } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { shopDetails } from "@/server/modules/shops/admin";

export const metadata: Metadata = {
  title: "Su taller",
  robots: { index: false },
};
export const instant = false;

const STATES = Object.keys(
  ORDER_STATE_META,
) as (keyof typeof ORDER_STATE_META)[];

const today = new Intl.DateTimeFormat("es-CR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Costa_Rica",
});

// Home: the order board as on the landing, empty and honest about it, and the next step.
export default async function Page() {
  await connection();
  const { ctx, person } = await requireShopSession();
  const shop = await shopDetails(ctx);
  return (
    <>
      <div className="grid gap-8">
        <section aria-labelledby="board-title" className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h1
              id="board-title"
              className="font-display text-app-hero font-black font-stretch-88%"
            >
              La pizarra
            </h1>
            <p className="text-app-label font-semibold text-ink-muted first-letter:uppercase">
              {today.format(new Date())}
            </p>
          </div>
          {can(ctx.role, { action: "viewTeam" }) && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-panel border-3 border-border-strong bg-accent p-4">
              <p className="min-w-0 flex-1 basis-60">
                <b className="block font-display text-app-title font-black font-stretch-88%">
                  Mientras llega la recepción de carros
                </b>
                <span className="text-accent-ink">
                  Invite a su equipo: cada quien entra con su propio correo.
                </span>
              </p>
              <Button asChild variant="ink" size="lg" className="max-sm:w-full">
                <Link href="/app/ajustes/equipo">Invitar al equipo</Link>
              </Button>
            </div>
          )}
          <div className="mt-5 overflow-hidden rounded-panel border-3 border-border-strong bg-surface-raised">
            <div className="flex items-baseline justify-between gap-3 border-b-3 border-border-strong px-4 py-3">
              <p className="font-display text-app-title font-black font-stretch-125%">
                Pizarra
              </p>
              <p className="truncate text-app-label text-ink-muted">
                {shop.name} · hoy
              </p>
            </div>
            {/* Phones scroll the columns sideways; the keyboard reaches them too. */}
            <ol
              aria-label="Columnas de la pizarra, sin carros"
              tabIndex={0}
              className="flex snap-x overflow-x-auto focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus xl:grid xl:grid-cols-6"
            >
              {STATES.map((state) => (
                <li
                  key={state}
                  className="flex min-h-48 w-[42%] shrink-0 snap-start flex-col gap-2 border-r-2 border-border-subtle p-2.5 last:border-r-0 sm:w-[30%] xl:w-auto"
                >
                  <OrderStateChip state={state} size="sm" />
                  <span className="grid flex-1 place-items-center rounded-chip border-2 border-dashed border-border-subtle text-app-meta font-bold text-ink-muted">
                    Libre
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <p className="mt-3 max-w-[60ch] text-app-label text-ink-muted">
            Todavía no hay carros en la pizarra: recibir carros llega en la
            próxima etapa de {brand.name}.
          </p>
        </section>

        <aside
          aria-labelledby="shop-title"
          className="overflow-hidden rounded-panel border-3 border-border-strong bg-surface-inverse lg:max-w-md"
        >
          <div className="surface-inverse px-5 pt-4 pb-4">
            <p className="text-app-meta font-bold tracking-[0.14em] text-ink-inverse-muted uppercase">
              Su taller
            </p>
            <h2
              id="shop-title"
              className="mt-1 font-display text-app-figure font-black break-words text-accent font-stretch-92%"
            >
              {shop.name}
            </h2>
          </div>
          {/* Phones already have the header's tape; the card keeps it on wide screens. */}
          <div className="hidden h-2 hazard lg:block" aria-hidden="true" />
          <dl className="grid gap-3 bg-surface-raised p-5">
            <div>
              <dt className="text-app-label text-ink-muted">Dónde</dt>
              <dd className="font-semibold">{cantonLabel(shop.canton)}</dd>
            </div>
            <div>
              <dt className="text-app-label text-ink-muted">Teléfono</dt>
              <dd className="numeric font-semibold">{shop.phone}</dd>
            </div>
            <div>
              <dt className="text-app-label text-ink-muted">Usted es</dt>
              <dd className="font-semibold">
                {roleLabel(ctx.role, person.roleForm)}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </>
  );
}

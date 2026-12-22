import { Car, CarProfile } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import {
  ORDER_STATE_META,
  OrderStateChip,
} from "@/components/domain/order-state-chip";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { cantonLabel } from "@/lib/costa-rica";
import { can } from "@/shared/permissions";
import { roleLabel } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { shopDetails } from "@/server/modules/shops/admin";
import {
  awaitingAcceptance,
  draftsInProgress,
} from "@/server/modules/receptions/receptions";
import { AwaitingAcceptance, InProgress } from "./recibir/parts";
import { liveSince } from "@/shared/live";
import { ShopShown } from "@/components/session-guard";

export const metadata: Metadata = {
  title: "Inicio",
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

// Home: the order board as on the landing, empty and honest about it, the receptions waiting for acceptance and those in progress, then the shop's own facts.
export default async function Page() {
  await connection();
  const since = liveSince();
  const { ctx, person } = await requireShopSession();
  const receives = can(ctx.role, { action: "receiveVehicles" });
  const [shop, drafts, awaiting] = await Promise.all([
    shopDetails(ctx),
    receives ? draftsInProgress(ctx) : null,
    receives ? awaitingAcceptance(ctx) : null,
  ]);
  const facts = [
    ["Dónde", cantonLabel(shop.canton)],
    ["Teléfono", shop.phone],
    ["Usted es", roleLabel(ctx.role, person.roleForm)],
  ] as const;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        title="La pizarra"
        aside={
          <p className="text-app-label font-bold text-ink-muted first-letter:uppercase">
            {today.format(new Date())}
          </p>
        }
      />

      <section
        aria-label="Pizarra"
        className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b-2 border-border-strong bg-surface-paper px-4 py-3 sm:px-5">
          <p className="font-display text-app-title font-extrabold">Pizarra</p>
          <p className="min-w-0 text-app-label break-words text-ink-muted">
            {shop.name} · hoy
          </p>
        </div>
        {/* Every column with its count: one list on phones, two across from 768 px and three from 1024 px, so a long state keeps room for its count (F2-F5). */}
        <ol
          aria-label="Columnas de la pizarra, sin carros"
          className="grid gap-0.5 border-b-2 border-border-subtle bg-border-subtle md:grid-cols-2 lg:grid-cols-3"
        >
          {STATES.map((state) => (
            <li
              key={state}
              className="flex min-h-tap-lg items-center justify-between gap-3 bg-surface-raised px-4 py-2.5 sm:px-5"
            >
              <OrderStateChip state={state} size="sm" />
              <span className="font-display numeric text-app-title font-extrabold text-ink-muted">
                0
              </span>
            </li>
          ))}
        </ol>
        <div className="grid justify-items-center gap-3 px-6 py-12 text-center sm:py-16">
          <span
            aria-hidden="true"
            className="grid size-14 place-items-center rounded-pill border-2 border-dashed border-border-field bg-surface-paper"
          >
            <Car weight="bold" className="size-7 text-ink-muted" />
          </span>
          <p className="font-display text-app-title font-extrabold text-balance">
            Todavía no hay carros en la pizarra
          </p>
          {receives && (
            <>
              <p className="max-w-[44ch] text-ink-muted">
                Para recibir uno, empiece por su placa.
              </p>
              <Link
                href="/app/recibir"
                className={buttonVariants({
                  size: "lg",
                  className: "mt-2 w-full sm:w-auto",
                })}
              >
                <CarProfile aria-hidden="true" weight="bold" />
                Recibir un vehículo
              </Link>
            </>
          )}
        </div>
      </section>

      {awaiting && (
        <AwaitingAcceptance
          shopId={ctx.shopId}
          since={since}
          receptions={awaiting}
        />
      )}

      {drafts && (
        <InProgress shopId={ctx.shopId} since={since} drafts={drafts} />
      )}

      <aside
        aria-labelledby="shop-title"
        className="grid overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised lg:grid-cols-[minmax(0,1.4fr)_minmax(0,3fr)]"
      >
        <div className="surface-inverse bg-surface-inverse px-5 py-4">
          <p className="text-app-meta font-bold tracking-[0.14em] text-ink-inverse-muted uppercase">
            Su taller
          </p>
          <h2
            id="shop-title"
            className="mt-1 font-display text-app-title font-extrabold break-words text-ink-inverse"
          >
            {shop.name}
          </h2>
        </div>
        <dl className="grid sm:grid-cols-3">
          {facts.map(([term, value]) => (
            <div
              key={term}
              className="grid content-start gap-0.5 border-t-2 border-border-subtle px-5 py-4 first:border-t-0 sm:border-t-0 sm:border-l-2 sm:first:border-l-0 lg:first:border-l-2"
            >
              <dt className="text-app-label text-ink-muted">{term}</dt>
              <dd
                className={
                  term === "Teléfono"
                    ? "numeric font-semibold"
                    : "font-semibold break-words"
                }
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </aside>
    </div>
  );
}

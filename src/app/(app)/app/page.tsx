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
import { customersDue } from "@/server/modules/customers/retention";
import { DueCustomers } from "./clientes/Due";
import { AwaitingAcceptance, InProgress } from "./recibir/parts";
import { liveSince } from "@/shared/live";
import { ShopShown } from "@/components/session-guard";
import { Region, RegionTitle } from "@/components/ui/region";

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

// Home: the order board as on the landing, empty and honest about it, the receptions waiting for acceptance and those in progress, then the shop's own facts; the owner's customers whose data ends soon first (F2-K2).
export default async function Page() {
  await connection();
  const since = liveSince();
  const { ctx, person } = await requireShopSession();
  const receives = can(ctx.role, { action: "receiveVehicles" });
  const [shop, due, drafts, awaiting] = await Promise.all([
    shopDetails(ctx),
    can(ctx.role, { action: "keepCustomer" }) ? customersDue(ctx) : null,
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
        className="flex flex-col overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b-2 border-border-strong bg-surface-paper px-4 py-3 sm:px-5">
          <p className="font-display text-app-title font-extrabold">Pizarra</p>
          <p className="min-w-0 text-app-label text-ink-muted">
            {shop.name} · hoy
          </p>
        </div>
        {/* Every column, without a count until F3's work orders fill them (F2-J4): under the reason on phones, two across from 768 px, three from 1024 px. */}
        <ol
          aria-label="Columnas de la pizarra"
          className="order-last grid gap-0.5 border-t-2 border-border-subtle bg-border-subtle md:order-none md:grid-cols-2 md:border-t-0 md:border-b-2 lg:grid-cols-3"
        >
          {STATES.map((state) => (
            <li
              key={state}
              className="flex min-h-tap-lg items-center justify-between gap-3 bg-surface-raised px-4 py-2.5 sm:px-5"
            >
              <OrderStateChip state={state} size="sm" />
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
            La pizarra se llena con las órdenes de trabajo
          </p>
          <p className="max-w-[48ch] text-ink-muted">
            Las órdenes llegan pronto. Por ahora, un vehículo recibido no
            aparece aquí: su recepción queda en la página del vehículo.
          </p>
          {receives && (
            <>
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

      {due && due.total > 0 && (
        <DueCustomers shopId={ctx.shopId} since={since} due={due} />
      )}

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

      <Region
        as="aside"
        className="grid overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised lg:grid-cols-[minmax(0,1.4fr)_minmax(0,3fr)]"
      >
        <div className="surface-inverse bg-surface-inverse px-5 py-4">
          <p className="text-app-meta font-bold tracking-[0.14em] text-ink-inverse-muted uppercase">
            Su taller
          </p>
          <RegionTitle className="mt-1 font-display text-app-title font-extrabold text-ink-inverse">
            {shop.name}
          </RegionTitle>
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
                    : "font-semibold"
                }
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Region>
    </div>
  );
}

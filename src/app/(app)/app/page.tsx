import type { Metadata } from "next";
import { connection } from "next/server";
import {
  ORDER_STATE_META,
  OrderStateChip,
} from "@/components/domain/order-state-chip";
import { brand } from "@/lib/brand";
import { cantonLabel } from "@/lib/costa-rica";
import { roleLabel } from "@/server/auth/rules";
import { requireShopSession } from "@/server/auth/session";
import { withShop } from "@/server/db";
import { CreatedNote } from "./CreatedNote";

export const metadata: Metadata = {
  title: "Su taller",
  robots: { index: false },
};
export const instant = false;

const STATES = Object.keys(
  ORDER_STATE_META,
) as (keyof typeof ORDER_STATE_META)[];

// Home: the order board, empty and honest about it, next to the shop's own card.
export default async function Page({ searchParams }: PageProps<"/app">) {
  await connection();
  const { ctx, person } = await requireShopSession();
  // Set by createShop's redirect: the note shows only for the shop just created, now active.
  const created = (await searchParams).creado === ctx.shopId;
  const shop = await withShop(ctx, (db) =>
    db.shop.findUniqueOrThrow({
      where: { id: ctx.shopId },
      select: { name: true, canton: true, phone: true },
    }),
  );
  return (
    <>
      {created && <CreatedNote shopName={shop.name} />}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <section aria-labelledby="board-title">
          <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
            Hoy en el taller
          </p>
          <h1
            id="board-title"
            className="mt-1 font-display text-app-hero font-black font-stretch-88%"
          >
            La pizarra
          </h1>

          <div className="mt-5 flex flex-col gap-4">
            <div className="order-first rounded-panel border-3 border-border-strong bg-surface-raised p-5">
              <p className="font-display text-app-title font-black text-balance font-stretch-88%">
                Todavía no hay carros en la pizarra
              </p>
              <p className="mt-2 max-w-[60ch] text-ink-muted">
                Recibir carros todavía no está disponible en {brand.name}, así
                que sus columnas están vacías.
              </p>
            </div>
            <ol
              aria-label="Columnas de la pizarra, sin carros"
              className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
            >
              {STATES.map((state) => (
                <li
                  key={state}
                  className="flex items-center justify-between gap-3 rounded-control bg-surface-sunken p-2 lg:grid lg:grid-rows-[auto_1fr] lg:items-stretch lg:justify-normal"
                >
                  <OrderStateChip state={state} size="sm" />
                  <span className="grid min-w-10 place-items-center rounded-chip text-app-label font-bold text-ink-muted lg:h-32 lg:border-2 lg:border-dashed lg:border-border-subtle">
                    <span className="numeric">0</span>
                    <span className="sr-only"> carros</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <aside
          aria-labelledby="shop-title"
          className="overflow-hidden rounded-panel border-3 border-border-strong bg-surface-inverse"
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

import { CarProfile } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ShopShown } from "@/components/session-guard";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { DELIVERED_HREF, filterOf } from "@/lib/board";
import { requireShopSession } from "@/server/auth/session";
import { customersDue } from "@/server/modules/customers/retention";
import { boardOrders } from "@/server/modules/orders/board";
import {
  awaitingAcceptance,
  draftsInProgress,
} from "@/server/modules/receptions/receptions";
import { liveSince } from "@/shared/live";
import { can } from "@/shared/permissions";
import { DueCustomers } from "./clientes/Due";
import { Board } from "./pizarra/Board";
import { AwaitingAcceptance, InProgress } from "./recibir/parts";

export const metadata: Metadata = {
  title: "Pizarra",
  robots: { index: false },
};
export const instant = false;

const today = new Intl.DateTimeFormat("es-CR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Costa_Rica",
});

// Pizarra (docs/f3.md, R25): the shop's open orders, the same for the four roles, a mechanic's opening on their own; under them, for who receives, the customers whose data ends soon, the receptions waiting for acceptance and those in progress.
export default async function Page({ searchParams }: PageProps<"/app">) {
  await connection();
  const since = liveSince();
  const now = new Date();
  const { ctx } = await requireShopSession();
  // A mechanic's board opens on «Mías» (R12).
  const mine = ctx.role === "mechanic" ? ctx.profileId : null;
  const ask = filterOf(await searchParams, mine);
  const receives = can(ctx.role, { action: "receiveVehicles" });
  const [board, due, drafts, awaiting] = await Promise.all([
    boardOrders(ctx, ask, now),
    can(ctx.role, { action: "keepCustomer" }) ? customersDue(ctx) : null,
    receives ? draftsInProgress(ctx) : null,
    receives ? awaitingAcceptance(ctx) : null,
  ]);
  return (
    <div data-wide className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <div className="grid gap-5 md:gap-6">
        <PageHeader
          title="La pizarra"
          aside={
            <>
              <p className="text-app-label font-bold text-ink-muted first-letter:uppercase">
                {today.format(now)}
              </p>
              <Link
                href={DELIVERED_HREF}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Ver entregadas
              </Link>
              {/* On a phone «Recibir» is at the thumb; an empty board has its own. */}
              {receives && board.total > 0 && (
                <Link
                  href="/app/recibir"
                  className={buttonVariants({
                    className: "max-md:hidden",
                  })}
                >
                  <CarProfile aria-hidden="true" weight="bold" />
                  Recibir un vehículo
                </Link>
              )}
            </>
          }
        />
        <Board
          shopId={ctx.shopId}
          since={since}
          now={now}
          ask={ask}
          board={board}
          receives={receives}
          mine={mine}
        />
      </div>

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
    </div>
  );
}

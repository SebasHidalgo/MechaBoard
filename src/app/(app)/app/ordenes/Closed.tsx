import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ended, momentShown } from "@/lib/corrections";
import { eventSaid, orderHref } from "@/lib/orders";
import type { Order } from "@/server/modules/orders/orders";

/** Erased with the vehicle in the shop, before the database refused it (docs/f3.md, R8). */
export const ERASED_ORDER =
  "Se borraron con el vehículo en el taller: esta orden ya no cambia.";

/** Why a step's page has no form now: the order moved, was voided, or the step is another role's; the last thing that happened is said, with who and when. */
export function Closed({
  order,
  shown,
  header,
  title,
  children,
}: {
  order: Order;
  // The page's own ShopShown.
  shown: React.ReactNode;
  header: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  const [last] = order.history;
  return (
    <div className="grid gap-8 md:gap-10">
      {shown}
      {header}
      <div className="grid max-w-2xl justify-items-start gap-5">
        <Notice title={title}>
          <span className="numeric wrap-anywhere">
            {children ?? (
              <>
                {eventSaid(last)} {ended(`Fue el ${momentShown(last.at)}`)}
              </>
            )}
          </span>
        </Notice>
        <Link
          href={orderHref(order.id)}
          className={buttonVariants({
            variant: "ink",
            size: "lg",
            className: "w-full sm:w-auto",
          })}
        >
          Ver la orden
        </Link>
      </div>
    </div>
  );
}

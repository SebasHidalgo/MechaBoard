import { KeptForm } from "@/components/kept-form";
import { LiveRefresh } from "@/components/live/live";
import { HowItWorks } from "@/components/ui/how-it-works";
import { PageHeader } from "@/components/ui/page-header";
import { plateShown } from "@/lib/customer-display";
import { orderHref, orderNumber } from "@/lib/orders";
import type { Order } from "@/server/modules/orders/orders";
import type { ActionResult } from "@/shared/result";
import { topics } from "@/shared/live";

export const stepHeader = (order: Order, title: string) => (
  <PageHeader
    back={{
      href: orderHref(order.id),
      label: `Orden ${orderNumber(order.number)}`,
    }}
    title={title}
    lead={
      <>
        <span className="plate-text">
          {plateShown(order.vehicle.plate, order.vehicle.noPlate)}
        </span>
        , {order.vehicle.line}
      </>
    }
  />
);

/** A change that asks something, on a page of its own, so it works before the scripts; another person's change is heard while it is open. */
export function StepPage({
  order,
  shown,
  shopId,
  profileId,
  since,
  title,
  name,
  answer,
  how,
  children,
}: {
  order: Order;
  // The page's own ShopShown.
  shown: React.ReactNode;
  shopId: string;
  profileId: string;
  since: number;
  title: string;
  name: string;
  answer: ActionResult<never> | null;
  how: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-8 md:gap-10">
      {shown}
      <LiveRefresh
        topic={topics.customers(shopId)}
        since={since}
        ids={[order.reception.id]}
      />
      {stepHeader(order, title)}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <KeptForm
            owner={`${profileId}:${shopId}`}
            name={name}
            answer={answer}
            // Another person's move draws an untouched form again, and never one being written.
            saved={order.revision}
          >
            {children}
          </KeptForm>
        </div>
        <HowItWorks lines={how} />
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { connection } from "next/server";
import { KeepsFocus } from "@/components/live/keeps-focus";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { orderHref } from "@/lib/orders";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { requireShopSession } from "@/server/auth/session";
import { orderById } from "@/server/modules/orders/orders";
import { asksWho } from "@/shared/order-moves";
import { liveSince } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { Closed, ERASED_ORDER } from "../../Closed";
import { DeliverForm } from "../../DeliverForm";
import { stepHeader, StepPage } from "../../StepPage";

export const metadata: Metadata = {
  title: "Entregar el vehículo",
  robots: { index: false },
};
export const instant = false;

const HOW = [
  "Quedan guardados el día, la hora, quién lo entregó y quién se lo llevó.",
  "La orden y su recepción quedan para consulta.",
  `Si fue un error, ${roleName("owner")} o ${roleName("admin")} pueden reabrir la entrega el mismo día.`,
];

// Delivering a vehicle (docs/f3.md, R7): ready, or before it is with why; the office's.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/ordenes/[id]/entregar">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const o = await orderById(ctx, id);
  if (!o) return <NotFoundHere />;
  const move = o.moves.find((m) => asksWho(m.move));
  const early = o.state !== "listo";
  const title =
    early && o.state !== "entregado" && !o.voided
      ? "Entregar sin terminar"
      : "Entregar el vehículo";
  if (!move || o.owner.name === null) {
    const moved = o.state === "entregado" || o.voided;
    return (
      <KeepsFocus>
        <Closed
          order={o}
          shown={<ShopShown shopId={ctx.shopId} />}
          header={stepHeader(o, title)}
          title={
            o.voided
              ? "Esta orden está anulada"
              : o.state === "entregado"
                ? "Este vehículo ya se entregó"
                : o.erased
                  ? "Los datos de su cliente se borraron"
                  : `Entregar es para ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}`
          }
        >
          {moved
            ? undefined
            : o.erased
              ? ERASED_ORDER
              : `Cuando vengan por el vehículo, avísele a ${roleName("reception")}.`}
        </Closed>
      </KeepsFocus>
    );
  }
  return (
    <KeepsFocus>
      <StepPage
        order={o}
        shown={<ShopShown shopId={ctx.shopId} />}
        shopId={ctx.shopId}
        profileId={ctx.profileId}
        since={since}
        title={title}
        name="entregar"
        answer={await carriedAnswer(await searchParams)}
        how={HOW}
      >
        <DeliverForm
          shopId={ctx.shopId}
          orderId={o.id}
          revision={o.revision}
          state={o.state}
          customer={o.owner.name}
          formToken={newFormToken()}
          cancelHref={orderHref(o.id)}
        />
      </StepPage>
    </KeepsFocus>
  );
}

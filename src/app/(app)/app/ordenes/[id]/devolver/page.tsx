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
import { can } from "@/shared/permissions";
import { liveSince } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { Closed, ERASED_ORDER } from "../../Closed";
import { SendBackForm } from "../../SendBackForm";
import { stepHeader, StepPage } from "../../StepPage";

export const metadata: Metadata = {
  title: "Devolver un paso",
  robots: { index: false },
};
export const instant = false;

const TITLE = "Devolver un paso";

// One step back, with why (docs/f3.md, R4): the office's.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/ordenes/[id]/devolver">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const o = await orderById(ctx, id);
  if (!o) return <NotFoundHere />;
  const back = o.moves.find((m) => m.move === "back");
  if (!back) {
    const may = can(ctx.role, {
      action: "moveOrder",
      move: "back",
      inCharge: o.inCharge,
    });
    return (
      <KeepsFocus>
        <Closed
          order={o}
          shown={<ShopShown shopId={ctx.shopId} />}
          header={stepHeader(o, TITLE)}
          title={
            o.voided
              ? "Esta orden está anulada"
              : o.state === "entregado"
                ? "Este vehículo ya se entregó"
                : o.erased
                  ? "Los datos de su cliente se borraron"
                  : !may
                    ? `Devolver un paso es para ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}`
                    : "Esta orden está en el primer paso"
          }
        >
          {o.erased && !o.voided && o.state !== "entregado"
            ? ERASED_ORDER
            : may || o.voided || o.state === "entregado"
              ? undefined
              : `Si hay que volver atrás, avísele a ${roleName("reception")}.`}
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
        title={TITLE}
        name="devolver"
        answer={await carriedAnswer(await searchParams)}
        how={[
          "La orden vuelve un solo paso, al anterior.",
          "El motivo queda en el historial, para que nadie se pregunte por qué volvió.",
        ]}
      >
        <SendBackForm
          shopId={ctx.shopId}
          orderId={o.id}
          revision={o.revision}
          state={o.state}
          formToken={newFormToken()}
          cancelHref={orderHref(o.id)}
        />
      </StepPage>
    </KeepsFocus>
  );
}

import type { Metadata } from "next";
import { connection } from "next/server";
import { KeepsFocus } from "@/components/live/keeps-focus";
import { LiveRefresh } from "@/components/live/live";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { NOBODY, orderHref } from "@/lib/orders";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { requireShopSession } from "@/server/auth/session";
import { membersToAssign, orderById } from "@/server/modules/orders/orders";
import { can } from "@/shared/permissions";
import { liveSince, topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { AssignForm } from "../../AssignForm";
import { Closed, ERASED_ORDER } from "../../Closed";
import { stepHeader, StepPage } from "../../StepPage";

export const metadata: Metadata = {
  title: "Asignar la orden",
  robots: { index: false },
};
export const instant = false;

// Who has the order in charge (docs/f3.md, R16): the office's.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/ordenes/[id]/asignar">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const o = await orderById(ctx, id);
  if (!o) return <NotFoundHere />;
  const title = o.mechanicId ? "Cambiar mecánico" : "Asignar la orden";
  const may = can(ctx.role, {
    action: "assignOrder",
    free: o.mechanicId === null,
    self: false,
  });
  if (!o.assigns) {
    const gone = o.erased && !o.voided && o.state !== "entregado";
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
                : gone
                  ? "Los datos de su cliente se borraron"
                  : `Asignar es para ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}`
          }
        >
          {gone
            ? ERASED_ORDER
            : may || o.voided || o.state === "entregado"
              ? undefined
              : o.takes
                ? "Esta orden no la tiene nadie: puede tomarla usted desde su página."
                : o.inCharge
                  ? "Esta orden la tiene usted."
                  : `Esta orden la tiene ${o.mechanic ?? "otra persona"}.`}
        </Closed>
      </KeepsFocus>
    );
  }
  const members = await membersToAssign(ctx);
  return (
    <KeepsFocus>
      {/* How many each one has changes with any order, and who there is with the team. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        kinds={["reception"]}
      />
      <StepPage
        order={o}
        shown={<ShopShown shopId={ctx.shopId} />}
        shopId={ctx.shopId}
        profileId={ctx.profileId}
        since={since}
        title={title}
        name="asignar"
        answer={await carriedAnswer(await searchParams)}
        how={[
          "Una sola persona la tiene a cargo, y puede ser cualquiera del taller.",
          "Esa persona la ve en «Mías» y la mueve: del diagnóstico a dejarla lista.",
          "Queda en el historial quién la asignó y a quién.",
        ]}
      >
        <AssignForm
          shopId={ctx.shopId}
          orderId={o.id}
          revision={o.revision}
          mechanic={{ id: o.mechanicId ?? NOBODY, name: o.mechanic }}
          members={members}
          formToken={newFormToken()}
          cancelHref={orderHref(o.id)}
        />
      </StepPage>
    </KeepsFocus>
  );
}

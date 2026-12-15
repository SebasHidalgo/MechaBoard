import type { Metadata } from "next";
import { connection } from "next/server";
import { ShopShown } from "@/components/session-guard";
import { requireShopSession } from "@/server/auth/session";
import { can } from "@/shared/permissions";
import { liveSince } from "@/shared/live";
import { DraftView } from "./DraftView";
import { NewVehicle } from "./NewVehicle";
import { ReceiveNoAccess } from "./parts";
import { PlateStep } from "./PlateStep";

export const metadata: Metadata = {
  title: "Recibir",
  robots: { index: false },
};
export const instant = false;

// Recibir (F2-F, R8; one page since F2-F4, docs/f2.md): the plate's search is step 1, and each step of a draft is an address of this page.
export default async function Page({
  searchParams,
}: PageProps<"/app/recibir">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "receiveVehicles" }))
    return (
      <ReceiveNoAccess title="Recibir un vehículo">
        <ShopShown shopId={ctx.shopId} />
      </ReceiveNoAccess>
    );
  const params = await searchParams;
  const view =
    typeof params.recepcion === "string" ? (
      <DraftView
        ctx={ctx}
        id={params.recepcion}
        params={params}
        since={since}
      />
    ) : params.agregar === "1" ? (
      <NewVehicle ctx={ctx} params={params} />
    ) : (
      <PlateStep ctx={ctx} params={params} since={since} />
    );
  return (
    <>
      <ShopShown shopId={ctx.shopId} />
      {view}
    </>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { plateShown } from "@/lib/customer-display";
import { plateKey } from "@/lib/normalize";
import { lastYear } from "@/lib/vehicle-form";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { catalogMakes } from "@/server/modules/customers/catalog";
import { customerById } from "@/server/modules/customers/customers";
import { can } from "@/shared/permissions";
import { EMPTY } from "../../../vehiculos/values";
import { VehicleForm } from "../../../vehiculos/VehicleForm";
import { ReceiveNoAccess } from "../../parts";

export const metadata: Metadata = {
  title: "Nuevo vehículo",
  robots: { index: false },
};
export const instant = false;

// The vehicle of a plate the search did not find (F2-F): the plate comes typed, and saving it starts its reception.
export default async function Page({
  searchParams,
}: PageProps<"/app/recibir/nuevo/vehiculo">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "receiveVehicles" }))
    return (
      <ReceiveNoAccess title="Recibir un vehículo">
        <ShopShown shopId={ctx.shopId} />
      </ReceiveNoAccess>
    );
  const params = await searchParams;
  const sent = typeof params.placa === "string" ? params.placa : "";
  const plate = plateKey(sent) ?? plateKey(sent, true);
  const c = await customerById(
    ctx,
    typeof params.cliente === "string" ? params.cliente : "",
  );
  if (!c) redirect("/app/recibir?aviso=cliente-no-esta");
  const back = plate
    ? `/app/recibir/nuevo?${new URLSearchParams({ placa: plate })}`
    : "/app/recibir";
  if (c.erasedAt)
    return (
      <div className="grid gap-8 md:gap-10">
        <ShopShown shopId={ctx.shopId} />
        <PageHeader
          back={{ href: back, label: "¿De quién es?" }}
          title="Nuevo vehículo"
        />
        <Notice title="Este cliente fue borrado" className="max-w-2xl">
          No se le agregan vehículos. Elija o agregue al cliente que lo trae
          ahora.
        </Notice>
      </div>
    );
  const answer = await carriedAnswer(params);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{ href: back, label: "¿De quién es?" }}
        title={
          plate
            ? `Nuevo vehículo: ${plateShown(plate, false)}`
            : "Nuevo vehículo"
        }
        lead={`De ${c.name}. Al guardarlo empieza su recepción.`}
      />
      <div className="max-w-3xl rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
        <KeptForm owner={`${ctx.profileId}:${ctx.shopId}`} answer={answer}>
          <VehicleForm
            shopId={ctx.shopId}
            customerId={c.id}
            knownPlate
            formToken={newFormToken()}
            initial={{ ...EMPTY, plate: plate ? plateShown(plate, false) : "" }}
            makes={await catalogMakes(ctx)}
            models={[]}
            lastYear={lastYear()}
            cancelHref={back}
          />
        </KeptForm>
      </div>
    </div>
  );
}

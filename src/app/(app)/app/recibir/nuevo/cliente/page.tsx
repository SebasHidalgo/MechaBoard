import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { plateShown } from "@/lib/customer-display";
import { plateKey } from "@/lib/normalize";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { can } from "@/shared/permissions";
import { CustomerForm } from "../../../clientes/CustomerForm";
import { KindLead } from "../../../clientes/KindLead";
import { EMPTY, fromSearch } from "../../../clientes/values";
import { ReceiveNoAccess } from "../../parts";

export const metadata: Metadata = {
  title: "Nuevo cliente",
  robots: { index: false },
};
export const instant = false;

// The owner of a plate the search did not find (F2-F): the customer's form, then the vehicle's, with the plate along.
export default async function Page({
  searchParams,
}: PageProps<"/app/recibir/nuevo/cliente">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "receiveVehicles" }))
    return (
      <ReceiveNoAccess title="Recibir un vehículo">
        <ShopShown shopId={ctx.shopId} />
      </ReceiveNoAccess>
    );
  const params = await searchParams;
  const plate = plateKey(typeof params.placa === "string" ? params.placa : "");
  if (!plate) redirect("/app/recibir");
  const answer = await carriedAnswer(params);
  const typed = typeof params.buscado === "string" ? params.buscado : "";
  const back = `/app/recibir/nuevo?${new URLSearchParams({ placa: plate })}`;
  return (
    <div className="group/page grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{ href: back, label: "¿De quién es?" }}
        title={`El dueño de ${plateShown(plate, false)}`}
        lead={<KindLead />}
      />
      <div className="max-w-3xl rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
        <KeptForm owner={`${ctx.profileId}:${ctx.shopId}`} answer={answer}>
          <CustomerForm
            shopId={ctx.shopId}
            formToken={newFormToken()}
            initial={answer ? EMPTY : fromSearch(typed)}
            keptId={null}
            cancelHref={back}
            receivePlate={plate}
          />
        </KeptForm>
      </div>
    </div>
  );
}

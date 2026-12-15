import type { Metadata } from "next";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { HowItWorks } from "@/components/ui/how-it-works";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { plateLine } from "@/lib/customer-display";
import { lastYear } from "@/lib/vehicle-form";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { catalogMakes, modelsOf } from "@/server/modules/customers/catalog";
import { vehicleById } from "@/server/modules/customers/vehicles";
import { can } from "@/shared/permissions";
import { NoAccess } from "../../../clientes/NoAccess";
import { HOW } from "../../how";
import { valuesOf } from "../../values";
import { VehicleForm } from "../../VehicleForm";
import { NotFoundHere } from "@/components/page-answers";

export const metadata: Metadata = {
  title: "Editar vehículo",
  robots: { index: false },
};
export const instant = false;

// The whole form as saved, the plate included (F2-E); the owner changes apart, with «Cambiar dueño».
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/vehiculos/[id]/editar">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "editCustomers" }))
    return (
      <NoAccess title="Editar vehículo">
        <ShopShown shopId={ctx.shopId} />
      </NoAccess>
    );
  const { id } = await params;
  const v = await vehicleById(ctx, id);
  if (!v) return <NotFoundHere />;
  const back = { href: `/app/vehiculos/${v.id}`, label: "Vehículo" };
  const answer = await carriedAnswer(await searchParams);
  const initial = valuesOf(v);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={back}
        title="Editar vehículo"
        lead={plateLine(v.plate, v.noPlate)}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <KeptForm
            owner={`${ctx.profileId}:${ctx.shopId}`}
            answer={answer}
            saved={initial}
          >
            <VehicleForm
              shopId={ctx.shopId}
              vehicleId={v.id}
              initial={initial}
              makes={await catalogMakes(ctx)}
              models={v.make ? await modelsOf(ctx, v.make.id) : []}
              lastYear={lastYear()}
              cancelHref={back.href}
            />
          </KeptForm>
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}

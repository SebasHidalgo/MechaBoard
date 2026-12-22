import type { Metadata } from "next";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { LiveRefresh } from "@/components/live/live";
import { HowItWorks } from "@/components/ui/how-it-works";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { lastYear } from "@/lib/vehicle-form";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { vehicleFormStart } from "@/server/modules/customers/catalog";
import { customerById } from "@/server/modules/customers/customers";
import { liveSince, topics } from "@/shared/live";
import { can } from "@/shared/permissions";
import { NoAccess } from "../../../NoAccess";
import { HOW } from "../../../../vehiculos/how";
import { EMPTY } from "../../../../vehiculos/values";
import { VehicleForm } from "../../../../vehiculos/VehicleForm";
import { NotFoundHere } from "@/components/page-answers";

export const metadata: Metadata = {
  title: "Nuevo vehículo",
  robots: { index: false },
};
export const instant = false;

// A vehicle added from its owner's page (F2-E; docs/f2.md, R4 to R6).
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/clientes/[id]/vehiculos/nuevo">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "editCustomers" }))
    return (
      <NoAccess title="Nuevo vehículo">
        <ShopShown shopId={ctx.shopId} />
      </NoAccess>
    );
  const { id } = await params;
  const c = await customerById(ctx, id);
  if (!c) return <NotFoundHere />;
  const back = { href: `/app/clientes/${c.id}`, label: "Cliente" };
  if (c.erasedAt)
    return (
      <div className="grid gap-8 md:gap-10">
        <ShopShown shopId={ctx.shopId} />
        <PageHeader back={back} title="Nuevo vehículo" />
        <Notice title="Este cliente fue borrado" className="max-w-2xl">
          No se le agregan vehículos. Agréguelo al cliente que lo trae ahora.
        </Notice>
      </div>
    );
  const { catalog, answer } = await vehicleFormStart(
    ctx,
    await carriedAnswer(await searchParams),
  );
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Its owner erased by another: the form goes (F2-K). */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        ids={[c.id]}
      />
      <PageHeader back={back} title="Nuevo vehículo" lead={`De ${c.name}`} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <KeptForm owner={`${ctx.profileId}:${ctx.shopId}`} answer={answer}>
            <VehicleForm
              shopId={ctx.shopId}
              customerId={c.id}
              formToken={newFormToken()}
              initial={EMPTY}
              catalog={catalog}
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

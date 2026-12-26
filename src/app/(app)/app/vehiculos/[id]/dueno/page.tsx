import type { Metadata } from "next";
import { connection } from "next/server";
import { LiveRefresh } from "@/components/live/live";
import { HowItWorks } from "@/components/ui/how-it-works";
import { PageHeader } from "@/components/ui/page-header";
import { TrailText } from "@/components/ui/trail-text";
import { ShopShown } from "@/components/session-guard";
import { plateLine } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import { vehicleFieldErrors } from "@/lib/vehicle-form";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { customerById } from "@/server/modules/customers/customers";
import { customerList } from "@/server/modules/customers/list";
import { vehicleById } from "@/server/modules/customers/vehicles";
import { liveSince, topics } from "@/shared/live";
import { can } from "@/shared/permissions";
import { NoAccess } from "../../../clientes/NoAccess";
import { foundOf, overIn, ownerFrom } from "../../owner";
import { OwnerFlow } from "../../OwnerFlow";
import { OwnerChange } from "./OwnerChange";
import { NotFoundHere } from "@/components/page-answers";

export const metadata: Metadata = {
  title: "Cambiar dueño",
  robots: { index: false },
};
export const instant = false;

const HOW = [
  "Busque al nuevo dueño por nombre, teléfono, cédula o placa, y elíjalo. Si no es cliente todavía, agréguelo aquí mismo.",
  "El vehículo pasa a ese cliente. El historial de cada uno lo anota, con la fecha.",
  "La página del vehículo guarda la lista de sus dueños anteriores.",
];

// «Cambiar dueño» (F2-E, F2-F2; docs/f2.md, R7): the owner search over the shop's customers, «Cliente nuevo» in place, then the change.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/vehiculos/[id]/dueno">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "editCustomers" }))
    return (
      <NoAccess title="Cambiar dueño">
        <ShopShown shopId={ctx.shopId} />
      </NoAccess>
    );
  const { id } = await params;
  const v = await vehicleById(ctx, id);
  if (!v) return <NotFoundHere />;
  const search = await searchParams;
  const text = (k: string) => (typeof search[k] === "string" ? search[k] : "");
  const named = text("dueno");
  const c =
    named && named !== v.owner.id ? await customerById(ctx, named) : null;
  const chosen = c && !c.erasedAt ? ownerFrom(c) : null;
  const gone =
    named && named !== v.owner.id && !chosen
      ? (vehicleFieldErrors([c ? "ownerId.borrado" : "ownerId.no-esta"])
          .ownerId ?? null)
      : null;
  const query = text("q").trim().slice(0, LIMITS.name);
  const asked = text("buscar") === "1";
  const results =
    query && !chosen
      ? foundOf(await customerList(ctx, { query, byId: asked }))
      : null;
  const adding = text("nuevo") === "1" && !chosen;
  const answer = await carriedAnswer(search);
  const owner = v.owner.name ?? "un cliente borrado";
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Passed to another meanwhile: the form says so (docs/forms.md, "Someone else's save"). */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        ids={[v.id]}
      />
      <PageHeader
        back={{ href: `/app/vehiculos/${v.id}`, label: "Vehículo" }}
        title="Cambiar dueño"
        lead={
          <>
            <TrailText line={plateLine(v.plate, v.noPlate)} />, ahora de {owner}
            .
          </>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="grid gap-6 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <OwnerFlow
            shopId={ctx.shopId}
            param="dueno"
            path={`/app/vehiculos/${v.id}/dueno`}
            keep={{}}
            label="Buscar al nuevo dueño"
            current={v.owner.id}
            chosen={chosen}
            over={overIn(text("de"))}
            gone={gone}
            query={query}
            asked={asked}
            results={results}
            adding={adding}
            newOwner={{
              keptOwner: `${ctx.profileId}:${ctx.shopId}`,
              formToken: newFormToken(),
              fields: { paraVehiculo: v.id },
              answer: adding ? answer : null,
            }}
            kept={null}
          >
            <OwnerChange
              shopId={ctx.shopId}
              vehicleId={v.id}
              owner={{ id: v.owner.id, name: owner }}
              formToken={newFormToken()}
              volver={null}
              answer={adding ? null : answer}
            />
          </OwnerFlow>
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}

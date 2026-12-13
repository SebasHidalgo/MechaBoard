import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { plateShown } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import { lastYear, vehicleFieldErrors } from "@/lib/vehicle-form";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { catalogMakes } from "@/server/modules/customers/catalog";
import { customerById } from "@/server/modules/customers/customers";
import { customerList } from "@/server/modules/customers/list";
import { can } from "@/shared/permissions";
import { foundOf, ownerFrom } from "../../../vehiculos/owner";
import { OwnerFlow } from "../../../vehiculos/OwnerFlow";
import { EMPTY } from "../../../vehiculos/values";
import { VehicleForm } from "../../../vehiculos/VehicleForm";
import { ReceiveNoAccess } from "../../parts";

export const metadata: Metadata = {
  title: "Nuevo vehículo",
  robots: { index: false },
};
export const instant = false;

const PATH = "/app/recibir/nuevo/vehiculo";

// The vehicle of a plate the search did not find (F2-F2): its owner chosen in the same form, and saving it starts its reception.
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
  const text = (k: string) => (typeof params[k] === "string" ? params[k] : "");
  const plate = plateKey(text("placa")) ?? plateKey(text("placa"), true);
  if (!plate) redirect("/app/recibir");
  const shown = plateShown(plate, false);
  const back = `/app/recibir?${new URLSearchParams({ placa: plate })}`;
  // The owner the address names; one gone or erased since is said at «Dueño», and another is chosen.
  const named = text("cliente");
  const c = named ? await customerById(ctx, named) : null;
  const chosen = c && !c.erasedAt ? ownerFrom(c) : null;
  const gone = !named
    ? null
    : (vehicleFieldErrors([c ? "customerId.borrado" : "customerId.no-esta"])
        .customerId ?? null);
  const query = text("q").trim().slice(0, LIMITS.name);
  const asked = text("buscar") === "1";
  const results =
    query && !chosen
      ? foundOf(await customerList(ctx, { query, byId: asked }))
      : null;
  const adding = text("nuevo") === "1" && !chosen;
  const answer = await carriedAnswer(params);
  const owner = `${ctx.profileId}:${ctx.shopId}`;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{ href: back, label: "Recibir" }}
        title={`Nuevo vehículo: ${shown}`}
        lead="Elija a quién pertenece y anote el vehículo. Al guardarlo empieza su recepción."
      />
      <div className="max-w-3xl rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
        <OwnerFlow
          shopId={ctx.shopId}
          param="cliente"
          path={PATH}
          keep={{ placa: plate }}
          label="Buscar al dueño"
          chosen={chosen}
          gone={chosen ? null : gone}
          query={query}
          asked={asked}
          results={results}
          adding={adding}
          newOwner={{
            keptOwner: owner,
            formToken: newFormToken(),
            fields: { recibir: plate },
            answer: adding ? answer : null,
          }}
        >
          <KeptForm owner={owner} answer={adding ? null : answer}>
            <VehicleForm
              shopId={ctx.shopId}
              knownPlate
              withOwner
              formToken={newFormToken()}
              initial={{ ...EMPTY, plate: shown }}
              makes={await catalogMakes(ctx)}
              models={[]}
              lastYear={lastYear()}
              cancelHref={back}
            />
          </KeptForm>
        </OwnerFlow>
      </div>
    </div>
  );
}

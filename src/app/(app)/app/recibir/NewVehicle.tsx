import { KeptForm } from "@/components/kept-form";
import { plateShown } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import { RECIBIR, TO_RECIBIR } from "@/lib/reception";
import { lastYear, vehicleFieldErrors } from "@/lib/vehicle-form";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { vehicleFormStart } from "@/server/modules/customers/catalog";
import { customerById } from "@/server/modules/customers/customers";
import { customerList } from "@/server/modules/customers/list";
import { foundOf, ownerFrom } from "../vehiculos/owner";
import { OwnerFlow } from "../vehiculos/OwnerFlow";
import { EMPTY } from "../vehiculos/values";
import { VehicleForm } from "../vehiculos/VehicleForm";
import { Frame } from "./Frame";
import type { ReceiveCtx } from "./parts";
import { moved } from "@/components/page-answers";

// Step 1 with a plate the search did not find (F2-F2; in Recibir itself since F2-F4): its owner, then the vehicle; saving starts its reception.
export async function NewVehicle({
  ctx,
  params,
}: {
  ctx: ReceiveCtx;
  params: Record<string, string | string[] | undefined>;
}) {
  const text = (k: string) => (typeof params[k] === "string" ? params[k] : "");
  const sent = text("placa");
  // A key that is no plate is how a vehicle without one is known (R5).
  const plated = plateKey(sent);
  const plate = plated ?? plateKey(sent, true);
  if (!plate) return moved(RECIBIR, TO_RECIBIR);
  const shown = plated ? plateShown(plate, false) : plate;
  const back = `${RECIBIR}?${new URLSearchParams({ placa: shown })}`;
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
  const carried = await carriedAnswer(params);
  const { catalog, answer } = await vehicleFormStart(ctx, carried);
  const owner = `${ctx.profileId}:${ctx.shopId}`;
  return (
    <Frame
      draft={null}
      current={1}
      shopId={ctx.shopId}
      title={
        <>
          <span className="plate-text">{shown}</span> es nuevo aquí
        </>
      }
      lead="Elija de quién es y anote el vehículo; lo demás se puede completar después. Al guardarlo sigue la recepción."
    >
      <OwnerFlow
        shopId={ctx.shopId}
        param="cliente"
        path={RECIBIR}
        keep={{ placa: plate, agregar: "1" }}
        label="Buscar al dueño"
        level={3}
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
        <KeptForm owner={owner} name="vehiculo" answer={adding ? null : answer}>
          <VehicleForm
            shopId={ctx.shopId}
            receive
            withOwner
            formToken={newFormToken()}
            initial={{ ...EMPTY, plate: shown, noPlate: plated ? "" : "on" }}
            catalog={catalog}
            lastYear={lastYear()}
            cancelHref={back}
          />
        </KeptForm>
      </OwnerFlow>
    </Frame>
  );
}

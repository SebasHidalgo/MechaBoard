import { LiveRefresh } from "@/components/live/live";
import { STEPS } from "@/lib/reception";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import {
  findPlate,
  type PlateFound,
} from "@/server/modules/receptions/receptions";
import { topics } from "@/shared/live";
import { CustomerSearch } from "../clientes/CustomerSearch";
import { SearchTyped } from "../clientes/SearchTyped";
import { Frame } from "./Frame";
import { PlateResult, type ReceiveCtx } from "./parts";
import { StartForm } from "./StartForm";

const PLATE_MAX = 40;

// What a screen reader hears when the search answers.
function said(found: PlateFound) {
  if (found.exact) return "Encontrado. ¿Es este?";
  if (found.near.length) return `${found.near.length} parecidas.`;
  return found.plate ? "Placa nueva aquí." : "Nada encontrado.";
}

// Step 1 (F2-F, R8): the plate as typed, and what it finds; a draft started by anyone comes live.
export async function PlateStep({
  ctx,
  params,
  since,
}: {
  ctx: ReceiveCtx;
  params: Record<string, string | string[] | undefined>;
  since: number;
}) {
  const typed =
    typeof params.placa === "string"
      ? params.placa.trim().slice(0, PLATE_MAX)
      : "";
  const [found, answer] = await Promise.all([
    typed ? findPlate(ctx, typed) : null,
    carriedAnswer(params),
  ]);
  const exact = found?.exact;
  return (
    <Frame
      draft={null}
      current={1}
      shopId={ctx.shopId}
      title={STEPS[0].title}
      lead={STEPS[0].lead}
    >
      {/* What it shows (F2-F5): its draft's saves (started, gone or received come by its vehicle, PlateResult); else a vehicle added that may be the plate. */}
      {exact?.draft ? (
        <LiveRefresh
          topic={topics.receptions(ctx.shopId)}
          since={since}
          ids={[exact.draft.id]}
        />
      ) : (
        typed &&
        !exact && (
          <LiveRefresh
            topic={topics.customers(ctx.shopId)}
            since={since}
            kinds={["vehicle"]}
          />
        )
      )}
      <SearchTyped searched={typed}>
        <CustomerSearch
          face
          query={typed}
          path="/app/recibir"
          param="placa"
          label="Placa del vehículo"
          name="Buscar la placa"
          placeholder="Ej.: ABC-123"
          hint="Escríbala con o sin guion, en mayúscula o minúscula."
          maxLength={PLATE_MAX}
        />
        <p aria-live="polite" className="sr-only">
          {found && said(found)}
        </p>
        {found && (
          <PlateResult
            shopId={ctx.shopId}
            since={since}
            typed={typed}
            found={found}
            start={
              exact && (
                <StartForm
                  shopId={ctx.shopId}
                  vehicleId={exact.vehicle.id}
                  plate={typed}
                  formToken={newFormToken()}
                  answer={answer}
                />
              )
            }
          />
        )}
      </SearchTyped>
    </Frame>
  );
}

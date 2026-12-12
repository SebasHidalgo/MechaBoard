import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { STEPS } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import {
  draftsInProgress,
  findPlate,
  type PlateFound,
} from "@/server/modules/receptions/receptions";
import { can } from "@/shared/permissions";
import { CustomerSearch } from "../clientes/CustomerSearch";
import { InProgress, PlateResult, ReceiveNoAccess } from "./parts";
import { liveSince } from "@/shared/live";
import { StartForm } from "./StartForm";

export const metadata: Metadata = {
  title: "Recibir",
  robots: { index: false },
};
export const instant = false;

const PLATE_MAX = 40;

// What a screen reader hears when the search answers.
function said(found: PlateFound) {
  if (found.exact) return "Encontrado. ¿Es este?";
  if (found.near.length) return `${found.near.length} parecidas.`;
  return found.plate ? "Placa nueva aquí." : "Nada encontrado.";
}

// Recibir (F2-F; docs/f2.md, R8): the plate first, as typed; what it finds, and the receptions in progress.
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
  const typed =
    typeof params.placa === "string"
      ? params.placa.trim().slice(0, PLATE_MAX)
      : "";
  const [found, drafts, answer] = await Promise.all([
    typed ? findPlate(ctx, typed) : null,
    draftsInProgress(ctx),
    carriedAnswer(params),
  ]);
  const exact = found?.exact;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader title="Recibir un vehículo" lead={STEPS[0].lead} />
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-6 lg:rounded-panel lg:border-2 lg:border-border-strong lg:bg-surface-raised lg:p-7">
          <CustomerSearch
            query={typed}
            path="/app/recibir"
            param="placa"
            label={STEPS[0].title}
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
        </div>
        <InProgress shopId={ctx.shopId} since={since} drafts={drafts} />
      </div>
    </div>
  );
}

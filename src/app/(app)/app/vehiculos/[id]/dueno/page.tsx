import { UserPlus } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { buttonVariants } from "@/components/ui/button";
import { HowItWorks } from "@/components/ui/how-it-works";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { plateLine } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import { ownerReturn } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { customerList } from "@/server/modules/customers/list";
import { vehicleById } from "@/server/modules/customers/vehicles";
import { can } from "@/shared/permissions";
import { CustomerSearch } from "../../../clientes/CustomerSearch";
import { NoAccess } from "../../../clientes/NoAccess";
import { OwnerChoice } from "./OwnerChoice";

export const metadata: Metadata = {
  title: "Cambiar dueño",
  robots: { index: false },
};
export const instant = false;

const HOW = [
  "Busque al nuevo dueño por nombre, teléfono o placa, y elíjalo.",
  "El vehículo pasa a ese cliente. El historial de cada uno lo anota, con la fecha.",
  "La página del vehículo guarda la lista de sus dueños anteriores.",
];

// «Cambiar dueño» (F2-E; docs/f2.md, R7): the search over the shop's customers, then one chosen.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/vehiculos/[id]/dueno">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "editCustomers" }))
    return (
      <NoAccess title="Cambiar dueño">
        <ShopShown shopId={ctx.shopId} />
      </NoAccess>
    );
  const { id } = await params;
  const v = await vehicleById(ctx, id);
  if (!v) notFound();
  const search = await searchParams;
  const query =
    typeof search.q === "string" ? search.q.trim().slice(0, LIMITS.name) : "";
  const rows = query ? (await customerList(ctx, { query, page: 1 })).rows : [];
  const answer = await carriedAnswer(search);
  const path = `/app/vehiculos/${v.id}/dueno`;
  // From a reception's step 2 (F2-F): its way back, kept through the search and the choice.
  const volver = ownerReturn(search.volver);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={
          volver
            ? { href: volver, label: "Recepción" }
            : { href: `/app/vehiculos/${v.id}`, label: "Vehículo" }
        }
        title="Cambiar dueño"
        lead={`${plateLine(v.plate, v.noPlate)}, ahora de ${v.owner.name ?? "un cliente borrado"}.`}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="grid gap-6 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <CustomerSearch
            query={query}
            path={path}
            keep={volver ? { volver } : {}}
            label="Buscar al nuevo dueño"
          />
          {rows.length > 0 ? (
            <OwnerChoice
              shopId={ctx.shopId}
              vehicleId={v.id}
              ownerId={v.owner.id}
              formToken={newFormToken()}
              query={query}
              volver={volver}
              rows={rows}
              answer={answer}
            />
          ) : (
            query && (
              <div className="grid justify-items-start gap-3 rounded-control border-2 border-dashed border-border-field bg-surface-paper p-5">
                <p className="font-bold break-words">Nadie con «{query}»</p>
                <p className="text-app-label text-ink-muted">
                  Si el nuevo dueño no es cliente todavía, agréguelo y vuelva a
                  este vehículo.
                </p>
                <Link
                  href={`/app/clientes/nuevo?buscado=${encodeURIComponent(query)}`}
                  className={buttonVariants({ variant: "ink", size: "sm" })}
                >
                  <UserPlus aria-hidden="true" weight="bold" />
                  Agregarlo como cliente
                </Link>
              </div>
            )
          )}
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}

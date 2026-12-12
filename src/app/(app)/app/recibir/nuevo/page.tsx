import {
  ArrowRight,
  Buildings,
  UserPlus,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PlateBadge } from "@/components/domain/plate-badge";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import { receptionVehicleHref } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { customerList } from "@/server/modules/customers/list";
import { can } from "@/shared/permissions";
import { CustomerSearch } from "../../clientes/CustomerSearch";
import { ReceiveNoAccess } from "../parts";

export const metadata: Metadata = {
  title: "¿De quién es?",
  robots: { index: false },
};
export const instant = false;

// A plate the search did not find (F2-F): its owner, found or added, then the vehicle; the plate travels along.
export default async function Page({
  searchParams,
}: PageProps<"/app/recibir/nuevo">) {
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
  const query =
    typeof params.q === "string" ? params.q.trim().slice(0, LIMITS.name) : "";
  const rows = query ? (await customerList(ctx, { query })).rows : [];
  const shown = plateShown(plate, false);
  const fresh = `/app/recibir/nuevo/cliente?${new URLSearchParams({ placa: plate, ...(query && { buscado: query }) })}`;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{
          href: `/app/recibir?${new URLSearchParams({ placa: plate })}`,
          label: "Recibir",
        }}
        title={`¿De quién es ${shown}?`}
        lead="Busque al dueño entre los clientes, o agréguelo si es nuevo."
      />
      <div className="grid max-w-3xl gap-6 lg:rounded-panel lg:border-2 lg:border-border-strong lg:bg-surface-raised lg:p-7">
        <CustomerSearch
          query={query}
          path="/app/recibir/nuevo"
          keep={{ placa: plate }}
          label="Buscar al dueño"
          placeholder="Ej.: Mora o 8888-1234"
        />
        <p aria-live="polite" className="sr-only">
          {query &&
            (rows.length === 1 ? "1 cliente" : `${rows.length} clientes`)}
        </p>
        {rows.length > 0 && (
          <section aria-labelledby="duenos" className="grid gap-3">
            <h2 id="duenos" className="text-app-label font-bold">
              Toque al dueño
            </h2>
            <ul className="grid gap-2">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link
                    href={receptionVehicleHref(plate, r.id)}
                    className="flex min-h-tap-lg items-center gap-3 rounded-control border-2 border-border-strong bg-surface-paper px-4 py-3 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    <span className="grid min-w-0 flex-1 gap-1">
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-bold break-words">{r.name}</span>
                        {r.kind === "company" && (
                          <span className="inline-flex items-center gap-1 rounded-pill border-[1.5px] border-border-strong bg-surface-raised px-2 py-px text-app-meta font-bold">
                            <Buildings
                              aria-hidden="true"
                              weight="bold"
                              className="size-3.5"
                            />
                            Empresa
                          </span>
                        )}
                      </span>
                      {(r.phone || r.vehicles.length > 0) && (
                        <span className="flex flex-wrap items-center gap-1.5">
                          {r.phone && (
                            <span className="mr-1.5 numeric text-app-label font-semibold">
                              {phoneShown(r.phone)}
                            </span>
                          )}
                          {r.vehicles.map((v) => (
                            <PlateBadge
                              key={`${v.noPlate}:${v.plate}`}
                              size="sm"
                              plate={plateShown(v.plate, v.noPlate)}
                            />
                          ))}
                        </span>
                      )}
                    </span>
                    <ArrowRight
                      aria-hidden="true"
                      weight="bold"
                      className="size-5 shrink-0"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="grid justify-items-start gap-3 border-t-2 border-border-subtle pt-6">
          <p className="text-app-label text-ink-muted">
            {query && rows.length === 0
              ? `Nadie con «${query}». Si es un cliente nuevo, agréguelo.`
              : "¿No es cliente todavía?"}
          </p>
          <Link
            href={fresh}
            className={buttonVariants({
              variant: rows.length ? "outline" : "primary",
              size: "lg",
              className: "w-full sm:w-auto",
            })}
          >
            <UserPlus aria-hidden="true" weight="bold" />
            Cliente nuevo
          </Link>
        </div>
      </div>
    </div>
  );
}

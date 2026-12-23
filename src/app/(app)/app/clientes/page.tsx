import {
  AddressBook,
  Buildings,
  CaretRight,
  MagnifyingGlass,
  UserPlus,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlateBadge } from "@/components/domain/plate-badge";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { liveSince, topics } from "@/shared/live";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { ShopShown } from "@/components/session-guard";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { ID_SEARCH_LIMITED } from "@/lib/customer-form";
import { LIMITS } from "@/lib/customers";
import { requireShopSession } from "@/server/auth/session";
import {
  customerList,
  type CustomerRow,
} from "@/server/modules/customers/list";
import { can } from "@/shared/permissions";
import { Region, RegionTitle } from "@/components/ui/region";
import { CustomerSearch } from "./CustomerSearch";
import { NoAccess } from "./NoAccess";
import { SearchTyped, TypedLink } from "./SearchTyped";

export const metadata: Metadata = {
  title: "Clientes",
  robots: { index: false },
};
export const instant = false;

const MATCHED: Record<NonNullable<CustomerRow["matched"]>, string> = {
  plate: "Por la placa: abre el vehículo",
  phone: "Por el teléfono",
  id: "Por la identificación",
  name: "Por el nombre",
  vehicle: "Por el vehículo",
};

const one = (v: string | string[] | undefined) =>
  typeof v === "string" ? v : "";

// Clientes (F2-D): the search on top, then every customer by name, or what the search found in R11's order.
export default async function Page({
  searchParams,
}: PageProps<"/app/clientes">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "browseCustomers" }))
    return (
      <NoAccess title="Clientes">
        <ShopShown shopId={ctx.shopId} />
      </NoAccess>
    );
  const params = await searchParams;
  const query = one(params.q).trim().slice(0, LIMITS.name);
  const asked = one(params.buscar) === "1";
  const list = await customerList(ctx, {
    query,
    page: Number(one(params.pagina)) || 1,
    byId: asked,
  });
  const count = list.rows.length;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* New, edited, a vehicle's new owner, erased: the list follows (docs/realtime.md). */}
      <LiveRefresh topic={topics.customers(ctx.shopId)} since={since} />
      <PageHeader
        title="Clientes"
        lead="Busque por placa, nombre o teléfono, aunque se escriba mal; por la cédula completa, con «Buscar»."
        aside={
          <Link
            href="/app/clientes/nuevo"
            className={buttonVariants({
              size: "lg",
              className: "w-full md:w-auto",
            })}
          >
            <UserPlus aria-hidden="true" weight="bold" />
            Agregar cliente
          </Link>
        }
      />
      <SearchTyped searched={query}>
        <div className="max-w-3xl">
          <CustomerSearch query={query} asked={asked} />
        </div>
        <Region className="grid gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <RegionTitle className="font-display text-app-title font-extrabold break-words">
              {query ? `Resultados para «${query}»` : "Todos los clientes"}
            </RegionTitle>
            <p
              aria-live="polite"
              className="numeric text-app-label text-ink-muted"
            >
              {query
                ? count === 1
                  ? "1 cliente"
                  : `${count} clientes${count === LIMITS.searchResults ? `, los ${LIMITS.searchResults} primeros` : ""}`
                : list.total === 1
                  ? "1 cliente"
                  : `${list.total} clientes`}
            </p>
          </div>
          {list.idLimited && (
            <Notice tone="warning">{ID_SEARCH_LIMITED}</Notice>
          )}
          {/* Mounted while empty too: the first row that arrives is marked. */}
          <LiveRows>
            {count ? (
              <Rows rows={list.rows} searched={!!query} />
            ) : query ? (
              <Empty
                icon="search"
                title={`Nadie con «${query}»`}
                line="Pruebe con otra parte de la placa, del nombre o del teléfono, o agréguelo como cliente nuevo."
                action={{
                  href: `/app/clientes/nuevo?buscado=${encodeURIComponent(query)}`,
                  label: "Agregarlo como cliente",
                }}
              />
            ) : (
              <Empty
                icon="none"
                title="Todavía no hay clientes"
                line="Cada cliente que agregue queda aquí, con sus vehículos."
              />
            )}
          </LiveRows>
          {!query && (
            <Pagination
              label="Páginas de clientes"
              page={list.page}
              pages={list.pages}
              href={(p) =>
                p === 1 ? "/app/clientes" : `/app/clientes?pagina=${p}`
              }
            />
          )}
        </Region>
      </SearchTyped>
    </div>
  );
}

// One bordered list: stacked rows on phones, columns under a paper head row from 1024 px.
function Rows({ rows, searched }: { rows: CustomerRow[]; searched: boolean }) {
  const columns =
    "lg:grid lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,1.6fr)_1.5rem] lg:items-center lg:gap-6";
  return (
    <div className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
      <div
        aria-hidden="true"
        className={`hidden border-b-2 border-border-strong bg-surface-paper px-5 py-2.5 text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase ${columns}`}
      >
        <span>Cliente</span>
        <span>Teléfono</span>
        <span>Vehículos</span>
        <span />
      </div>
      <ul className="divide-y-2 divide-border-subtle">
        {rows.map((r) => (
          <li key={r.id} data-live-key={r.id}>
            <Link
              href={
                r.matchedVehicle
                  ? `/app/vehiculos/${r.matchedVehicle}`
                  : `/app/clientes/${r.id}`
              }
              className={`grid min-h-tap-lg grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3.5 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken sm:px-5 ${columns}`}
            >
              <span className="grid min-w-0 gap-1">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-bold break-words">{r.name}</span>
                  {r.kind === "company" && (
                    <span className="inline-flex items-center gap-1 rounded-pill border-[1.5px] border-border-strong bg-surface-paper px-2 py-px text-app-meta font-bold">
                      <Buildings
                        aria-hidden="true"
                        weight="bold"
                        className="size-3.5"
                      />
                      Empresa
                    </span>
                  )}
                </span>
                {r.contactName && (
                  <span className="text-app-label break-words text-ink-muted">
                    Contacto: {r.contactName}
                  </span>
                )}
                {searched && r.matched && (
                  <span className="inline-flex items-center gap-1 text-app-label font-semibold text-ink-muted">
                    <MagnifyingGlass
                      aria-hidden="true"
                      weight="bold"
                      className="size-3.5"
                    />
                    {MATCHED[r.matched]}
                  </span>
                )}
              </span>
              <CaretRight
                aria-hidden="true"
                weight="bold"
                className="col-start-2 row-span-3 row-start-1 size-5 text-ink-muted lg:col-start-4 lg:row-span-1"
              />
              <span className="col-start-1 flex flex-wrap items-center gap-x-3 gap-y-1 lg:col-start-2 lg:row-start-1">
                {r.phone && (
                  <span className="numeric font-semibold">
                    {phoneShown(r.phone)}
                  </span>
                )}
                {r.hasWhatsapp && (
                  <span className="inline-flex items-center gap-1 text-app-label font-semibold text-ink-muted">
                    <WhatsappLogo
                      aria-hidden="true"
                      weight="bold"
                      className="size-4"
                    />
                    WhatsApp
                  </span>
                )}
              </span>
              <span className="col-start-1 flex flex-wrap items-center gap-1.5 lg:col-start-3 lg:row-start-1">
                {r.vehicles.length === 0 ? (
                  <span className="text-app-label text-ink-muted">
                    Sin vehículos
                  </span>
                ) : (
                  <>
                    {r.vehicles.map((v) => (
                      <PlateBadge
                        key={`${v.noPlate}:${v.plate}`}
                        size="sm"
                        plate={plateShown(v.plate, v.noPlate)}
                        className={
                          r.matchedPlate === v.plate
                            ? "bg-surface-sunken"
                            : undefined
                        }
                      />
                    ))}
                    {r.vehicleCount > r.vehicles.length && (
                      <span className="numeric text-app-label font-semibold text-ink-muted">
                        y {r.vehicleCount - r.vehicles.length} más
                      </span>
                    )}
                  </>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// An empty list: dashed panel, one icon, a title, one line and at most one action.
function Empty({
  icon,
  title,
  line,
  action,
}: {
  icon: "search" | "none";
  title: string;
  line: string;
  action?: { href: string; label: string };
}) {
  const Icon = icon === "search" ? MagnifyingGlass : AddressBook;
  return (
    <div className="grid justify-items-center gap-3 rounded-panel border-2 border-dashed border-border-field bg-surface-paper px-6 py-12 text-center sm:py-16">
      <span
        aria-hidden="true"
        className="grid size-14 place-items-center rounded-pill border-2 border-dashed border-border-field bg-surface-raised"
      >
        <Icon weight="bold" className="size-7 text-ink-muted" />
      </span>
      <p className="font-display text-app-title font-extrabold text-balance break-words">
        {title}
      </p>
      <p className="max-w-[48ch] text-ink-muted">{line}</p>
      {action && (
        <TypedLink
          href={action.href}
          param="buscado"
          className={buttonVariants({
            variant: "outline",
            className: "mt-2 w-full sm:w-auto",
          })}
        >
          {action.label}
        </TypedLink>
      )}
    </div>
  );
}

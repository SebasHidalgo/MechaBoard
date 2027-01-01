import {
  ArrowsLeftRight,
  Car,
  PencilSimple,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { OrderStateChip } from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { ShopShown } from "@/components/session-guard";
import {
  COLOR_LABEL,
  FUEL_LABEL,
  VEHICLE_TYPE_LABEL,
  plateShown,
  vehicleTrailLine,
} from "@/lib/customer-display";
import { requireShopSession } from "@/server/auth/session";
import { LiveRefresh } from "@/components/live/live";
import { liveSince, topics } from "@/shared/live";
import { customerById } from "@/server/modules/customers/customers";
import { vehicleById, vehicleTrail } from "@/server/modules/customers/vehicles";
import { can } from "@/shared/permissions";
import { TrailText } from "@/components/ui/trail-text";
import { orderHref, orderNumber } from "@/lib/orders";
import { cn } from "@/lib/utils";
import { COLOR_SWATCH } from "@/lib/vehicle-options";
import { roleName } from "@/shared/roles";
import type { OrderState } from "@/lib/tokens";
import {
  Heading,
  None,
  PhoneActions,
  Row,
  VoidedTag,
} from "../../clientes/parts";
import { NotFoundHere } from "@/components/page-answers";
import { Region, RegionTitle } from "@/components/ui/region";

export const metadata: Metadata = {
  title: "Vehículo",
  robots: { index: false },
};
export const instant = false;

const zone = { timeZone: "America/Costa_Rica" } as const;
const dateOf = new Intl.DateTimeFormat("es-CR", { ...zone, dateStyle: "long" });
const shortOf = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  dateStyle: "medium",
});
const whenOf = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  dateStyle: "medium",
  timeStyle: "short",
});

type Vehicle = NonNullable<Awaited<ReturnType<typeof vehicleById>>>;

// The vehicle's page (F2-E): its data, its owner as the role may see them (R12), its former owners, and its trail for owners and admins.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/vehiculos/[id]">) {
  await connection();
  const read = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const v = await vehicleById(ctx, id);
  if (!v) return <NotFoundHere />;
  const owner = await customerById(ctx, v.owner.id);
  const page = Number((await searchParams).historial) || 1;
  const trail = can(ctx.role, { action: "readCustomerTrail" })
    ? await vehicleTrail(ctx, v.id, page)
    : null;
  const edit = can(ctx.role, { action: "editCustomers" });
  const name =
    [v.make?.name ?? v.makeOther, v.model?.name ?? v.modelOther, v.year]
      .filter(Boolean)
      .join(" ") || VEHICLE_TYPE_LABEL[v.type];
  const since = v.owners.find((o) => o.toAt === null)?.fromAt ?? v.createdAt;
  const former = v.owners.filter((o) => o.toAt !== null);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* The vehicle, its owner and its history (docs/realtime.md). */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={read}
        ids={[v.id, v.owner.id]}
      />
      <PageHeader
        back={{ href: `/app/clientes/${v.owner.id}`, label: "Cliente" }}
        title={
          v.noPlate ? (
            <span className="plate-text">{v.plate}</span>
          ) : (
            <PlateBadge size="lg" plate={plateShown(v.plate, false)} />
          )
        }
        lead={
          <span className="font-semibold text-ink">
            {v.noPlate && "Sin placa · "}
            {name}
          </span>
        }
        aside={
          edit && (
            <Link
              href={`/app/vehiculos/${v.id}/editar`}
              className={buttonVariants({
                size: "lg",
                className: "w-full md:w-auto",
              })}
            >
              <PencilSimple aria-hidden="true" weight="bold" />
              Editar vehículo
            </Link>
          )
        }
      />
      <div className="grid items-start gap-8 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-10">
        <Data vehicle={v} />
        <div className="grid gap-8 md:gap-10">
          <Region className="grid gap-4">
            <Heading>Dueño</Heading>
            <div className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4">
                <div className="grid min-w-0 gap-0.5">
                  <Link
                    href={`/app/clientes/${v.owner.id}`}
                    className="inline-flex items-center justify-self-start text-app-field font-bold underline underline-offset-4"
                  >
                    {v.owner.name ?? "Cliente borrado"}
                  </Link>
                  <span className="text-app-label text-ink-muted">
                    {v.owner.kind === "company" ? "Empresa" : "Persona"} · dueño
                    desde el {dateOf.format(since)}
                  </span>
                </div>
                {edit && (
                  <Link
                    href={`/app/vehiculos/${v.id}/dueno`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    <ArrowsLeftRight aria-hidden="true" weight="bold" />
                    Cambiar dueño
                  </Link>
                )}
              </div>
              <div className="border-t-2 border-border-subtle">
                {owner?.erasedAt ? (
                  <div className="p-5">
                    <Notice>
                      Sus datos personales se borraron: el vehículo queda sin
                      nombre.
                    </Notice>
                  </div>
                ) : owner?.contacts ? (
                  <dl>
                    <Row
                      term={
                        owner.phoneLine === "landline"
                          ? "Teléfono fijo"
                          : "Teléfono"
                      }
                    >
                      <PhoneActions
                        phone={owner.contacts.phone}
                        whatsapp={owner.hasWhatsapp}
                      />
                    </Row>
                  </dl>
                ) : (
                  <div className="p-5">
                    <Notice>
                      Los datos de contacto son para {roleName("owner")},{" "}
                      {roleName("admin")} y {roleName("reception")}.
                    </Notice>
                  </div>
                )}
              </div>
            </div>
          </Region>

          <Region className="grid gap-4">
            <Heading count={former.length}>Dueños anteriores</Heading>
            {former.length ? (
              <ol className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                {former.map((o) => (
                  <li
                    key={`${o.customer.id}:${o.fromAt.toISOString()}`}
                    className="grid gap-0.5 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-5"
                  >
                    <Link
                      href={`/app/clientes/${o.customer.id}`}
                      className="inline-flex items-center justify-self-start font-semibold underline underline-offset-4"
                    >
                      {o.customer.name ?? "Cliente borrado"}
                    </Link>
                    <span className="numeric text-app-label text-ink-muted">
                      Del {shortOf.format(o.fromAt)} al{" "}
                      {shortOf.format(o.toAt ?? o.fromAt)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-ink-muted">
                No ha cambiado de dueño desde que está en el taller.
              </p>
            )}
          </Region>

          {trail && (
            <Region id={`historial-${v.id}`} className="grid gap-4">
              <Heading>Historial</Heading>
              <ol className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                {trail.events.map((e) => (
                  <li
                    key={e.id}
                    className="grid gap-0.5 px-4 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4 sm:px-5"
                  >
                    <time
                      dateTime={e.createdAt.toISOString()}
                      className="numeric text-app-label text-ink-muted"
                    >
                      {whenOf.format(e.createdAt)}
                    </time>
                    <span>
                      <TrailText
                        line={vehicleTrailLine(e, {
                          team: can(ctx.role, { action: "viewTeam" }),
                        })}
                      />
                      <VoidedTag event={e} />
                      <VisitOrder reception={e.reception} order={e.order} />
                    </span>
                  </li>
                ))}
              </ol>
              <Pagination
                label="Páginas del historial"
                page={trail.page}
                pages={trail.pages}
                href={(p) =>
                  p === 1
                    ? `/app/vehiculos/${v.id}#historial-${v.id}`
                    : `/app/vehiculos/${v.id}?historial=${p}#historial-${v.id}`
                }
              />
            </Region>
          )}
        </div>
      </div>
    </div>
  );
}

// A visit's work order, and where it is (docs/f3.md); a voided one's says no state.
function VisitOrder({
  reception: r,
  order,
}: {
  reception: { number: number | null; status: string } | null;
  order: { id: string; state: OrderState } | null;
}) {
  if (!order || !r || r.number === null) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
      <Link
        href={orderHref(order.id)}
        className="inline-flex min-h-tap items-center numeric font-semibold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus sm:min-h-8"
      >
        Orden {orderNumber(r.number)}
      </Link>
      {r.status === "received" && (
        <OrderStateChip state={order.state} size="sm" />
      )}
    </span>
  );
}

// The data card: what R4 asks, each as saved, «Sin indicar» for what may wait.
function Data({ vehicle: v }: { vehicle: Vehicle }) {
  const missing = <None>Sin indicar</None>;
  // Hairlines between the rows, and between the two of a pair.
  const line = "border-b-2 border-border-subtle";
  const beside = "border-l-2 border-border-subtle";
  const make = v.make?.name ?? v.makeOther;
  const model = v.model?.name ?? v.modelOther;
  return (
    <Region className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
      <div className="flex items-center gap-3 border-b-2 border-border-strong bg-surface-paper px-5 py-3">
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-pill bg-surface-inverse text-ink-inverse"
        >
          <Car weight="bold" className="size-5" />
        </span>
        <RegionTitle className="font-display text-app-title font-extrabold">
          Datos
        </RegionTitle>
      </div>
      <dl className="grid grid-cols-2 border-b-2 border-border-subtle">
        <Row
          term={v.noPlate ? "Sin placa / extranjera" : "Placa"}
          className={cn(line, "col-span-2")}
        >
          <span className="plate-text font-semibold">
            {plateShown(v.plate, v.noPlate)}
          </span>
        </Row>
        <Row term="Tipo" className={cn(line, "col-span-2")}>
          <span className="font-semibold">{VEHICLE_TYPE_LABEL[v.type]}</span>
        </Row>
        <Row term="Marca" className={line}>
          {make ? <span className="font-semibold">{make}</span> : missing}
        </Row>
        <Row term="Modelo" className={cn(line, beside)}>
          {model ? <span className="font-semibold">{model}</span> : missing}
        </Row>
        <Row term="Año" className={line}>
          {v.year ? (
            <span className="numeric font-semibold">{v.year}</span>
          ) : (
            missing
          )}
        </Row>
        <Row term="Color" className={cn(line, beside)}>
          {v.color ? (
            <span className="flex items-center gap-2 font-semibold">
              {COLOR_SWATCH[v.color] && (
                <span
                  aria-hidden="true"
                  className="size-4 shrink-0 rounded-pill border-[1.5px] border-border-strong"
                  style={{ background: COLOR_SWATCH[v.color] ?? undefined }}
                />
              )}
              {COLOR_LABEL[v.color]}
            </span>
          ) : (
            missing
          )}
        </Row>
        <Row term="Combustible" className={line}>
          {v.fuel ? (
            <span className="font-semibold">{FUEL_LABEL[v.fuel]}</span>
          ) : (
            missing
          )}
        </Row>
        <Row term="Motor" className={cn(line, beside)}>
          {v.engine ? (
            <span className="font-semibold">{v.engine}</span>
          ) : (
            missing
          )}
        </Row>
        <Row term="VIN" className="col-span-2">
          {v.vin ? (
            <span className="plate-text font-semibold">{v.vin}</span>
          ) : (
            missing
          )}
        </Row>
      </dl>
      <div className="px-5 py-4">
        <p className="text-app-label text-ink-muted">
          En el taller desde el {dateOf.format(v.createdAt)}
        </p>
      </div>
    </Region>
  );
}

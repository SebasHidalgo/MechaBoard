import { ArrowRight, Plus } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { PlateBadge } from "@/components/domain/plate-badge";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { receptionNumber } from "@/lib/acceptance";
import { belongingsText } from "@/lib/belongings";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { damagesText } from "@/lib/damage";
import { plateKey } from "@/lib/normalize";
import { orderHref, orderNumber } from "@/lib/orders";
import {
  DRAFT_DAYS,
  IN_PROGRESS_MAX,
  kmGrouped,
  kmShown,
  nextStep,
  placeOf,
  receptionHref,
  receptionVehicleHref,
  resumeHref,
  STEPS,
} from "@/lib/reception";
import type { StepValues } from "@/lib/step-values";
import type { requireShopSession } from "@/server/auth/session";
import type { Draft, PlateFound } from "@/server/modules/receptions/receptions";
import { topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { Region, RegionTitle } from "@/components/ui/region";
import { TypedLink } from "../clientes/SearchTyped";
import { ActionBar } from "./ActionBar";

// Recibir's pieces the server renders (F2-F; docs/f2.md, R8).

/** The person and the shop a Recibir view reads for. */
export type ReceiveCtx = Awaited<ReturnType<typeof requireShopSession>>["ctx"];

const zone = { timeZone: "America/Costa_Rica" } as const;
export const dayOf = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  dateStyle: "medium",
});
const whenOf = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  dateStyle: "medium",
  timeStyle: "short",
});

/** A draft's step fields as its form shows them. */
export const valuesOf = (
  d: Pick<
    Draft,
    | "broughtByName"
    | "broughtByPhone"
    | "reported"
    | "odometerKm"
    | "odometerUnreadable"
    | "fuel"
    | "fuelUnreadable"
    | "damages"
    | "belongings"
    | "belongingsNote"
    | "photosNoneReason"
  >,
): StepValues => ({
  broughtByName: d.broughtByName ?? "",
  broughtByPhone: d.broughtByPhone ? phoneShown(d.broughtByPhone) : "",
  reported: d.reported ?? "",
  odometer: d.odometerKm === null ? "" : kmGrouped(d.odometerKm),
  odometerUnreadable: d.odometerUnreadable ? "1" : "",
  fuel: d.fuel === null ? "" : String(d.fuel),
  fuelUnreadable: d.fuelUnreadable ? "1" : "",
  damages: damagesText(d.damages),
  belongings: belongingsText(d.belongings),
  belongingsNote: d.belongingsNote ?? "",
  photosNone: d.photosNoneReason ? "1" : "",
  photosNoneReason: d.photosNoneReason ?? "",
});

/** An erased customer keeps no name (R16). */
export const ownerName = (o: { name: string | null }) =>
  o.name ?? "Cliente borrado";

// A mechanic does not receive vehicles: the page's own state, where the page would be.
export function ReceiveNoAccess({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-8 md:gap-10">
      {children}
      <PageHeader back={{ href: "/app", label: "La pizarra" }} title={title} />
      <div className="grid max-w-2xl justify-items-start gap-5">
        <Notice
          title={`Recibir es para ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}`}
        >
          Con el rol {roleName("mechanic")} usted no recibe vehículos.
        </Notice>
        <Link
          href="/app"
          className={buttonVariants({
            variant: "ink",
            size: "lg",
            className: "w-full sm:w-auto",
          })}
        >
          Ir a la pizarra
        </Link>
      </div>
    </div>
  );
}

// The vehicle as each step shows it: its plate, what it is, its owner.
export function VehicleCard({
  vehicle,
  owner,
  children,
}: {
  vehicle: { plate: string; noPlate: boolean; line: string };
  owner: { name: string | null };
  children?: React.ReactNode;
}) {
  return (
    <div className="grid gap-3 rounded-control border-2 border-border-strong bg-surface-paper p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PlateBadge plate={plateShown(vehicle.plate, vehicle.noPlate)} />
        <div className="min-w-0">
          <p className="font-bold">{vehicle.line}</p>
          <p className="text-app-label text-ink-muted">De {ownerName(owner)}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

type Exact = NonNullable<PlateFound["exact"]>;

const term = "text-app-meta font-semibold text-ink-muted";

// «¿Es este?» (as the prototype): what it is, its owner, the last visit and reading; an open draft first (amendment 6).
function Match({
  shopId,
  since,
  found,
  start,
}: {
  shopId: string;
  since: number;
  found: Exact;
  start: React.ReactNode;
}) {
  const { vehicle, owner, lastVisit, lastKm, draft, order } = found;
  return (
    <>
      <Region className="grid gap-4 rounded-panel border-2 border-border-strong bg-surface-raised p-4 shadow-offset sm:p-5">
        {/* Its vehicle or owner edited, or a draft of it started, gone or received; its draft's saves come by PlateStep. */}
        <LiveRefresh
          topic={topics.customers(shopId)}
          since={since}
          ids={[vehicle.id, owner.id]}
        />
        <RegionTitle
          as="h3"
          className="font-display text-app-title font-extrabold"
        >
          ¿Es este?
        </RegionTitle>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <PlateBadge plate={plateShown(vehicle.plate, vehicle.noPlate)} />
          <p className="min-w-0 font-display text-app-heading font-extrabold">
            {vehicle.line}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3 border-t-2 border-border-subtle pt-3 sm:grid-cols-3">
          <div className="col-span-2 grid content-start gap-0.5 sm:col-span-1">
            <dt className={term}>Dueño</dt>
            <dd className="font-bold">{ownerName(owner)}</dd>
            {owner.phone && (
              <dd className="numeric text-app-label text-ink-muted">
                {phoneShown(owner.phone)}
              </dd>
            )}
          </div>
          <div className="grid content-start gap-0.5">
            <dt className={term}>Última visita</dt>
            <dd className="numeric font-bold">
              {lastVisit ? dayOf.format(lastVisit.at) : "Ninguna"}
            </dd>
          </div>
          <div className="grid content-start gap-0.5">
            <dt className={term}>Último kilometraje</dt>
            <dd className="numeric font-bold">
              {lastKm ? kmShown(lastKm.km) : "—"}
            </dd>
          </div>
        </dl>
        {order ? (
          // In the shop: delivered first, in its order (docs/f3.md, R7).
          <Notice tone="warning" title="Este vehículo ya está en el taller">
            <span className="numeric">
              Está en la orden {orderNumber(order.number)}. Para recibirlo de
              nuevo, primero entréguelo ahí.
            </span>
          </Notice>
        ) : draft ? (
          <Notice tone="warning" title="Ya tiene una recepción en curso">
            {draft.by ?? "Alguien que ya no está"} la empezó; el último cambio
            fue el {whenOf.format(draft.updatedAt)} y sigue donde quedó. No se
            abre otra para el mismo vehículo.
          </Notice>
        ) : (
          <>
            {owner.erased && (
              <Notice tone="warning" title="Su dueño fue borrado">
                Puede recibirlo; en el paso 2 se le asigna el dueño de ahora.
              </Notice>
            )}
            <p className="text-app-label text-ink-muted">
              Si es este, siga. Si el dueño cambió, lo cambia en el paso 2.
            </p>
          </>
        )}
      </Region>
      <ActionBar>
        {order ? (
          <Link
            href={orderHref(order.id)}
            className={buttonVariants({
              size: "lg",
              className: "flex-1 numeric",
            })}
          >
            Ver la orden {orderNumber(order.number)}
            <ArrowRight aria-hidden="true" weight="bold" />
          </Link>
        ) : draft ? (
          <Link
            href={resumeHref(draft.id, draft.step)}
            className={buttonVariants({
              size: "lg",
              className: "flex-1",
            })}
          >
            Seguir con esa recepción
            <ArrowRight aria-hidden="true" weight="bold" />
          </Link>
        ) : (
          start
        )}
      </ActionBar>
    </>
  );
}

const chip =
  "inline-flex min-h-tap items-center gap-2 rounded-control border-2 border-border-field bg-surface-raised px-2.5 py-1 hover:border-border-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken";

// What the plate found: the vehicle, plates that start so, or a new one added in this same step.
export function PlateResult({
  shopId,
  since,
  typed,
  found,
  start,
}: {
  shopId: string;
  since: number;
  typed: string;
  found: PlateFound;
  start: React.ReactNode;
}) {
  if (found.exact)
    return (
      <Match shopId={shopId} since={since} found={found.exact} start={start} />
    );
  const fresh = found.plate;
  // Not a plate: a vehicle without one, or with a foreign plate, is added by how it is known (R5).
  const free = fresh ? null : plateKey(typed, true);
  return (
    <>
      {found.near.length > 0 && (
        <Region className="grid gap-2">
          <RegionTitle
            as="h3"
            className="text-app-label font-bold text-ink-muted"
          >
            ¿Alguna de estas?
          </RegionTitle>
          <ul className="flex flex-wrap gap-2">
            {found.near.map(({ vehicle }) => (
              <li key={vehicle.id}>
                <Link
                  href={`/app/recibir?${new URLSearchParams({ placa: plateShown(vehicle.plate, vehicle.noPlate) })}`}
                  className={chip}
                >
                  <PlateBadge
                    size="sm"
                    plate={plateShown(vehicle.plate, vehicle.noPlate)}
                  />
                  <span className="text-app-label">{vehicle.line}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Region>
      )}
      {fresh ? (
        <>
          <Region className="grid gap-1 rounded-panel border-2 border-border-strong bg-surface-paper p-4 sm:p-5">
            <RegionTitle
              as="h3"
              className="font-display text-app-title font-extrabold"
            >
              <span className="plate-text">{plateShown(fresh, false)}</span> es
              nuevo aquí
            </RegionTitle>
            <p className="text-app-label text-ink-muted">
              Los datos del vehículo y de quién es, en este mismo paso. Lo demás
              se puede completar después.
            </p>
          </Region>
          <ActionBar>
            <TypedLink
              href={receptionVehicleHref(fresh, null)}
              param="placa"
              className={buttonVariants({
                size: "lg",
                className: "flex-1",
              })}
            >
              <Plus aria-hidden="true" weight="bold" />
              Agregar vehículo
            </TypedLink>
          </ActionBar>
        </>
      ) : (
        found.near.length === 0 && (
          <Notice title={`Nada con «${typed.trim()}»`}>
            <span className="grid justify-items-start gap-3">
              <span>
                Revise lo escrito. Un vehículo sin placa se busca por cómo se
                registró.
              </span>
              {free && (
                <TypedLink
                  href={receptionVehicleHref(free, null)}
                  param="placa"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <Plus aria-hidden="true" weight="bold" />
                  Agregarlo sin placa
                </TypedLink>
              )}
            </span>
          </Notice>
        )
      )}
    </>
  );
}

// «En curso»: the shop's drafts, for anyone who receives; each resumes where it stopped, live (docs/realtime.md).
export function InProgress({
  shopId,
  since,
  drafts,
}: {
  shopId: string;
  since: number;
  drafts: {
    id: string;
    step: number;
    updatedAt: Date;
    by: string | null;
    vehicle: { plate: string; noPlate: boolean; line: string };
    owner: { name: string | null };
  }[];
}) {
  return (
    <Region className="grid gap-3">
      <RegionTitle className="font-display text-app-heading font-extrabold">
        En curso
      </RegionTitle>
      <LiveRefresh topic={topics.receptions(shopId)} since={since} />
      {/* Mounted while empty too: the first row that arrives is marked. */}
      <LiveRows>
        {drafts.length === 0 ? (
          <p className="text-app-label text-ink-muted">
            Ninguna. Una recepción empezada queda aquí hasta terminarla.
          </p>
        ) : (
          <ul className="grid gap-2">
            {drafts.map((d) => (
              <li key={d.id} data-live-key={d.id} className="rounded-control">
                <Link
                  href={resumeHref(d.id, d.step)}
                  className="grid min-h-tap-lg gap-1 rounded-control border-2 border-border-strong bg-surface-raised px-3 py-2.5 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <PlateBadge
                      size="sm"
                      plate={plateShown(d.vehicle.plate, d.vehicle.noPlate)}
                    />
                    <span className="min-w-0 font-bold">
                      {ownerName(d.owner)}
                    </span>
                  </span>
                  <span className="text-app-label text-ink-muted">
                    {nextStepName(d.step)} · {d.by ?? "Alguien que ya no está"},{" "}
                    <span className="whitespace-nowrap">
                      {whenOf.format(d.updatedAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </LiveRows>
      {drafts.length >= IN_PROGRESS_MAX && (
        <p className="text-app-label text-ink-muted">
          Se muestran las {IN_PROGRESS_MAX} más recientes. Busque la placa para
          seguir con otra.
        </p>
      )}
      <p className="text-app-meta text-ink-muted">
        Una recepción sin cambios por {DRAFT_DAYS} días se descarta sola.
      </p>
    </Region>
  );
}

// «Esperan aceptación» (F2-J3): received for the customer to accept through the link, so nobody forgets them; each opens its page, where the link is sent again; live.
export function AwaitingAcceptance({
  shopId,
  since,
  receptions,
}: {
  shopId: string;
  since: number;
  receptions: {
    id: string;
    number: number;
    receivedAt: Date;
    vehicle: { plate: string; noPlate: boolean; line: string };
    owner: { name: string | null };
  }[];
}) {
  return (
    <Region className="grid gap-3">
      <RegionTitle className="font-display text-app-heading font-extrabold">
        Esperan aceptación
      </RegionTitle>
      <LiveRefresh topic={topics.receptions(shopId)} since={since} />
      <LiveRows>
        {receptions.length === 0 ? (
          <p className="text-app-label text-ink-muted">
            Ninguna. Una recepción que el cliente acepta por enlace queda aquí
            hasta que la acepte.
          </p>
        ) : (
          <ul className="grid gap-2">
            {receptions.map((r) => (
              <li key={r.id} data-live-key={r.id} className="rounded-control">
                <Link
                  href={receptionHref(r.id)}
                  className="grid min-h-tap-lg gap-1 rounded-control border-2 border-border-strong bg-surface-raised px-3 py-2.5 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <PlateBadge
                      size="sm"
                      plate={plateShown(r.vehicle.plate, r.vehicle.noPlate)}
                    />
                    <span className="min-w-0 font-bold">
                      {ownerName(r.owner)}
                    </span>
                  </span>
                  <span className="text-app-label text-ink-muted">
                    <span className="numeric">{receptionNumber(r.number)}</span>{" "}
                    · Recibida{" "}
                    <span className="whitespace-nowrap">
                      {whenOf.format(r.receivedAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </LiveRows>
      {receptions.length >= IN_PROGRESS_MAX && (
        <p className="text-app-label text-ink-muted">
          Se muestran las {IN_PROGRESS_MAX} que más esperan.
        </p>
      )}
    </Region>
  );
}

// Where a draft resumes, in words.
const nextStepName = (saved: number) =>
  `Sigue en: ${STEPS[placeOf(nextStep(saved)) - 1].title}`;

import { ArrowRight, Plus } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { PlateBadge } from "@/components/domain/plate-badge";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { phoneShown, plateShown } from "@/lib/customer-display";
import {
  DRAFT_DAYS,
  IN_PROGRESS_MAX,
  kmGrouped,
  kmShown,
  receptionVehicleHref,
  resumeHref,
  STEPS,
} from "@/lib/reception";
import type { StepValues } from "@/lib/step-values";
import type { Draft, PlateFound } from "@/server/modules/receptions/receptions";
import { topics } from "@/shared/live";
import { roleName } from "@/shared/roles";

// Recibir's pieces the server renders (F2-F; docs/f2.md, R8).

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
export const valuesOf = (d: Draft): StepValues => ({
  broughtByName: d.broughtByName ?? "",
  broughtByPhone: d.broughtByPhone ? phoneShown(d.broughtByPhone) : "",
  reported: d.reported ?? "",
  odometer: d.odometerKm === null ? "" : kmGrouped(d.odometerKm),
  fuel: d.fuel === null ? "" : String(d.fuel),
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
      <PageHeader back={{ href: "/app", label: "Inicio" }} title={title} />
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
          Ir a Inicio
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
          <p className="font-bold break-words">{vehicle.line}</p>
          <p className="text-app-label text-ink-muted">De {ownerName(owner)}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

type Exact = NonNullable<PlateFound["exact"]>;

// «¿Es este?»: the owner, the last visit and reading, and an open draft first (amendment 6).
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
  const { vehicle, owner, lastVisit, lastKm, draft } = found;
  return (
    <section aria-labelledby="es-este" className="grid gap-4">
      {/* Its vehicle or owner edited; a draft someone else starts comes with «En curso»'s topic. */}
      <LiveRefresh
        topic={topics.customers(shopId)}
        since={since}
        ids={[vehicle.id, owner.id]}
      />
      <h2 id="es-este" className="font-display text-app-heading font-extrabold">
        ¿Es este?
      </h2>
      <VehicleCard vehicle={vehicle} owner={owner}>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-t-2 border-border-subtle pt-3 text-app-label">
          <dt className="text-ink-muted">Dueño</dt>
          <dd className="font-bold break-words">{ownerName(owner)}</dd>
          <dt className="text-ink-muted">Última visita</dt>
          <dd className="numeric">
            {lastVisit ? dayOf.format(lastVisit.at) : "Ninguna"}
          </dd>
          <dt className="text-ink-muted">Último kilometraje</dt>
          <dd className="numeric">{lastKm ? kmShown(lastKm.km) : "—"}</dd>
        </dl>
      </VehicleCard>
      {draft ? (
        <>
          <Notice tone="warning" title="Ya tiene una recepción en curso">
            {draft.by ?? "Alguien que ya no está"} la empezó; el último cambio
            fue el {whenOf.format(draft.updatedAt)} y sigue donde quedó. No se
            abre otra para el mismo vehículo.
          </Notice>
          <Link
            href={resumeHref(draft.id, draft.step)}
            className={buttonVariants({
              size: "lg",
              className: "w-full sm:w-auto",
            })}
          >
            Seguir con esa recepción
            <ArrowRight aria-hidden="true" weight="bold" />
          </Link>
        </>
      ) : (
        <>
          {owner.erased && (
            <Notice tone="warning" title="Su dueño fue borrado">
              Puede recibirlo; en el paso 2 se le asigna el dueño de ahora.
            </Notice>
          )}
          {start}
          <p className="text-app-label text-ink-muted">
            Si es este, siga. Si el dueño cambió, lo cambia en el paso 2.
          </p>
        </>
      )}
    </section>
  );
}

// What the plate found: the vehicle, plates that start so, or a new one added without leaving the flow.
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
  return (
    <div className="grid gap-5">
      {found.near.length > 0 && (
        <section aria-labelledby="alguna" className="grid gap-3">
          <h2 id="alguna" className="text-app-label font-bold">
            ¿Alguna de estas?
          </h2>
          <ul className="grid gap-2">
            {found.near.map(({ vehicle, owner }) => (
              <li key={vehicle.id}>
                <Link
                  href={`/app/recibir?${new URLSearchParams({ placa: plateShown(vehicle.plate, vehicle.noPlate) })}`}
                  className="flex min-h-tap-lg items-center gap-3 rounded-control border-2 border-border-strong bg-surface-paper px-3 py-2 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <PlateBadge
                    size="sm"
                    plate={plateShown(vehicle.plate, vehicle.noPlate)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">
                      {vehicle.line}
                    </span>
                    <span className="block truncate text-app-label text-ink-muted">
                      De {ownerName(owner)}
                    </span>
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
      {fresh ? (
        <section
          aria-labelledby="nuevo"
          className="grid justify-items-start gap-3 rounded-control border-2 border-dashed border-border-field bg-surface-paper p-4 sm:p-5"
        >
          <h2 id="nuevo" className="font-bold">
            <PlateBadge size="sm" plate={plateShown(fresh, false)} /> es nuevo
            aquí
          </h2>
          <p className="text-app-label text-ink-muted">
            Se agrega con su dueño en un solo formulario, y sigue la recepción.
          </p>
          <Link
            href={receptionVehicleHref(fresh, null)}
            className={buttonVariants({
              size: "lg",
              className: "w-full sm:w-auto",
            })}
          >
            <Plus aria-hidden="true" weight="bold" />
            Agregar vehículo
          </Link>
        </section>
      ) : (
        found.near.length === 0 && (
          <Notice title={`Nada con «${typed.trim()}»`}>
            Revise lo escrito. Un vehículo sin placa se busca por cómo se
            registró.
          </Notice>
        )
      )}
    </div>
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
    <section aria-labelledby="en-curso" className="grid gap-3">
      <h2
        id="en-curso"
        className="font-display text-app-heading font-extrabold"
      >
        En curso
      </h2>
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
                    <span className="min-w-0 truncate font-bold">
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
    </section>
  );
}

// Where a draft resumes, in words.
function nextStepName(saved: number) {
  const next = STEPS.find((s) => s.n === saved + 1);
  return next ? `Sigue en: ${next.title}` : "Lista para revisar";
}

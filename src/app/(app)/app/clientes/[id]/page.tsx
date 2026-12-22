import {
  Buildings,
  Car,
  CaretRight,
  DownloadSimple,
  PencilSimple,
  Plus,
  Trash,
  User,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlateBadge } from "@/components/domain/plate-badge";
import { buttonVariants } from "@/components/ui/button";
import { Email } from "@/components/ui/email";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { ShopShown } from "@/components/session-guard";
import {
  ID_TYPE_LABEL,
  idMasked,
  idShown,
  phoneShown,
  plateShown,
  trailLine,
  vehicleLine,
} from "@/lib/customer-display";
import { receptionNumber } from "@/lib/acceptance";
import { requireShopSession } from "@/server/auth/session";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { liveSince, topics } from "@/shared/live";
import {
  customerById,
  customerTrail,
} from "@/server/modules/customers/customers";
import { vehiclesOf } from "@/server/modules/customers/vehicles";
import { can } from "@/shared/permissions";
import { TrailText } from "@/components/ui/trail-text";
import { roleName } from "@/shared/roles";
import { Heading, None, PhoneActions, Row, VoidedTag } from "../parts";
import { NotFoundHere } from "@/components/page-answers";
import { Region, RegionTitle } from "@/components/ui/region";

export const metadata: Metadata = {
  title: "Cliente",
  robots: { index: false },
};
export const instant = false;

const zone = { timeZone: "America/Costa_Rica" } as const;
const dateOf = new Intl.DateTimeFormat("es-CR", { ...zone, dateStyle: "long" });
const whenOf = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  dateStyle: "medium",
  timeStyle: "short",
});

type Customer = NonNullable<Awaited<ReturnType<typeof customerById>>>;

// The customer's page (F2-D): their data as the role may see it (R12), their vehicles, and their trail for owners and admins.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/clientes/[id]">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const c = await customerById(ctx, id);
  if (!c) return <NotFoundHere />;
  const vehicles = await vehiclesOf(ctx, c.id);
  const page = Number((await searchParams).historial) || 1;
  const trail = can(ctx.role, { action: "readCustomerTrail" })
    ? await customerTrail(ctx, c.id, page)
    : null;
  const browse = can(ctx.role, { action: "browseCustomers" });
  const links = { team: can(ctx.role, { action: "viewTeam" }) };
  const erased = !!c.erasedAt;
  // An erased customer gets no vehicle (amendment 3).
  const add =
    !erased &&
    can(ctx.role, { action: "editCustomers" }) &&
    `/app/clientes/${c.id}/vehiculos/nuevo`;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Its data, vehicles and history: every change to it or them names this customer. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        ids={[c.id]}
      />
      <PageHeader
        back={
          browse
            ? { href: "/app/clientes", label: "Clientes" }
            : { href: "/app", label: "Inicio" }
        }
        title={erased ? "Cliente borrado" : c.name}
        lead={erased ? undefined : c.kind === "company" ? "Empresa" : "Persona"}
        aside={
          !erased &&
          can(ctx.role, { action: "editCustomers" }) && (
            <Link
              href={`/app/clientes/${c.id}/editar`}
              className={buttonVariants({
                size: "lg",
                className: "w-full md:w-auto",
              })}
            >
              <PencilSimple aria-hidden="true" weight="bold" />
              Editar cliente
            </Link>
          )
        }
      />
      <div className="grid items-start gap-8 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-10">
        <div className="grid gap-6">
          <Data customer={c} />
          {!erased && can(ctx.role, { action: "eraseCustomer" }) && (
            <div className="grid gap-3 sm:flex sm:flex-wrap lg:grid">
              {/* A file, not a page: a plain link, so nothing is fetched ahead. */}
              <a
                href={`/app/clientes/${c.id}/exportar`}
                download
                className={buttonVariants({ variant: "outline" })}
              >
                <DownloadSimple aria-hidden="true" weight="bold" />
                Descargar sus datos
              </a>
              <Link
                href={`/app/clientes/${c.id}/borrar`}
                className={buttonVariants({ variant: "outline" })}
              >
                <Trash aria-hidden="true" weight="bold" />
                Borrar cliente
              </Link>
            </div>
          )}
        </div>
        <div className="grid gap-8 md:gap-10">
          <Region className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <Heading count={vehicles.length}>Vehículos</Heading>
              {add && vehicles.length > 0 && (
                <Link
                  href={add}
                  className={buttonVariants({
                    variant: "outline",
                    size: "sm",
                  })}
                >
                  <Plus aria-hidden="true" weight="bold" />
                  Agregar vehículo
                </Link>
              )}
            </div>
            <LiveRows>
              {vehicles.length ? (
                <ul className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                  {vehicles.map((v) => (
                    <li key={v.id} data-live-key={v.id}>
                      <Link
                        href={`/app/vehiculos/${v.id}`}
                        className="grid min-h-tap-lg grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3.5 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] sm:gap-x-5 sm:px-5"
                      >
                        <span className="justify-self-start">
                          <PlateBadge
                            size="sm"
                            plate={plateShown(v.plate, v.noPlate)}
                            className="max-w-full"
                          />
                        </span>
                        <CaretRight
                          aria-hidden="true"
                          weight="bold"
                          className="col-start-2 row-span-2 row-start-1 size-5 text-ink-muted sm:col-start-3 sm:row-span-1"
                        />
                        <span className="col-start-1 min-w-0 font-semibold break-words sm:col-start-2 sm:row-start-1">
                          {vehicleLine(v)}
                          {v.noPlate && (
                            <span className="block text-app-label font-normal text-ink-muted">
                              Sin placa
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="grid justify-items-center gap-2 rounded-panel border-2 border-dashed border-border-field bg-surface-paper px-6 py-10 text-center">
                  <span
                    aria-hidden="true"
                    className="grid size-12 place-items-center rounded-pill border-2 border-dashed border-border-field bg-surface-raised"
                  >
                    <Car weight="bold" className="size-6 text-ink-muted" />
                  </span>
                  <p className="font-bold">Todavía no tiene vehículos</p>
                  {add ? (
                    <Link
                      href={add}
                      className={buttonVariants({
                        variant: "ink",
                        className: "mt-2",
                      })}
                    >
                      <Plus aria-hidden="true" weight="bold" />
                      Agregar vehículo
                    </Link>
                  ) : (
                    <p className="max-w-[44ch] text-app-label text-ink-muted">
                      {erased
                        ? "Un cliente borrado no recibe vehículos."
                        : `Los agregan ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}.`}
                    </p>
                  )}
                </div>
              )}
            </LiveRows>
          </Region>
          {trail && (
            <Region id={`historial-${c.id}`} className="grid gap-4">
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
                    <span className="break-words">
                      <TrailText line={trailLine(e, links)} />
                      <VoidedTag event={e} />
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
                    ? `/app/clientes/${c.id}#historial-${c.id}`
                    : `/app/clientes/${c.id}?historial=${p}#historial-${c.id}`
                }
              />
            </Region>
          )}
        </div>
      </div>
    </div>
  );
}

// The data card: contacts only for the roles that see them; a mechanic gets the name alone (R12, answer 3).
function Data({ customer: c }: { customer: Customer }) {
  const k = c.contacts;
  const Kind = c.kind === "company" ? Buildings : User;
  return (
    <Region className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
      <div className="flex items-center gap-3 border-b-2 border-border-strong bg-surface-paper px-5 py-3">
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-pill bg-surface-inverse text-ink-inverse"
        >
          <Kind weight="bold" className="size-5" />
        </span>
        <RegionTitle className="font-display text-app-title font-extrabold">
          Datos
        </RegionTitle>
      </div>
      {c.erasedAt ? (
        <div className="p-5">
          <Notice>
            Sus datos personales se borraron el {dateOf.format(c.erasedAt)}. Sus
            vehículos quedan, sin nombre.
          </Notice>
        </div>
      ) : !k ? (
        <div className="grid gap-4 p-5">
          <Notice>
            Los datos de contacto son para {roleName("owner")},{" "}
            {roleName("admin")} y {roleName("reception")}.
          </Notice>
          <Since date={c.createdAt} />
        </div>
      ) : (
        <>
          <dl className="divide-y-2 divide-border-subtle border-b-2 border-border-subtle">
            <Row
              term={c.phoneLine === "landline" ? "Teléfono fijo" : "Teléfono"}
            >
              <PhoneActions phone={k.phone} whatsapp={c.hasWhatsapp} />
            </Row>
            {c.kind === "company" && (
              <Row term="Persona de contacto">
                {k.contactName || k.contactPhone ? (
                  <>
                    {k.contactName && (
                      <span className="font-semibold break-words">
                        {k.contactName}
                      </span>
                    )}
                    {k.contactPhone && (
                      <span className="numeric">
                        {phoneShown(k.contactPhone)}
                      </span>
                    )}
                  </>
                ) : (
                  <None>No tiene</None>
                )}
              </Row>
            )}
            <Row term="Correo">
              {k.email ? (
                <span className="font-semibold">
                  <Email address={k.email} />
                </span>
              ) : (
                <None>No lo dio</None>
              )}
            </Row>
            <Row term={k.idType ? ID_TYPE_LABEL[k.idType] : "Identificación"}>
              {k.idType && k.idNumber ? (
                <span className="numeric font-semibold">
                  {idShown(k.idType, k.idNumber)}
                </span>
              ) : k.idType ? (
                <>
                  <span className="numeric font-semibold">
                    {idMasked(k.idLast4)}
                  </span>
                  <span className="text-app-label text-ink-muted">
                    Completa solo para {roleName("owner")} y {roleName("admin")}
                    .
                  </span>
                </>
              ) : (
                <None>Sin indicar</None>
              )}
            </Row>
            <Row term="Notas">
              {k.notes ? (
                <span className="break-words whitespace-pre-line">
                  {k.notes}
                </span>
              ) : (
                <None>Sin notas</None>
              )}
            </Row>
            <Row term="Aviso de privacidad">
              {c.notice ? (
                <span>
                  Con la recepción{" "}
                  <Link
                    href={`/app/recepciones/${c.notice.id}`}
                    className="numeric font-semibold underline underline-offset-4"
                  >
                    {receptionNumber(c.notice.number!)}
                  </Link>
                  , aceptada el {dateOf.format(c.notice.acceptedAt!)}
                </span>
              ) : (
                <>
                  <span className="font-semibold">Sin aviso todavía</span>
                  <span className="text-app-label text-ink-muted">
                    Lo recibe con el texto de su primera recepción.
                  </span>
                </>
              )}
            </Row>
          </dl>
          <div className="px-5 py-4">
            <Since date={c.createdAt} />
          </div>
        </>
      )}
    </Region>
  );
}

function Since({ date }: { date: Date }) {
  return (
    <p className="text-app-label text-ink-muted">
      Cliente desde el {dateOf.format(date)}
    </p>
  );
}

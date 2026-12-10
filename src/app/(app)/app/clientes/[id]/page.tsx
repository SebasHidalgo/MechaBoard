import {
  Buildings,
  Car,
  PencilSimple,
  Phone,
  User,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
  whatsappLink,
} from "@/lib/customer-display";
import { requireShopSession } from "@/server/auth/session";
import {
  customerById,
  customerTrail,
} from "@/server/modules/customers/customers";
import { vehiclesOf } from "@/server/modules/customers/vehicles";
import { can } from "@/shared/permissions";
import { roleName } from "@/shared/roles";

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
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const c = await customerById(ctx, id);
  if (!c) notFound();
  const vehicles = await vehiclesOf(ctx, c.id);
  const page = Number((await searchParams).historial) || 1;
  const trail = can(ctx.role, { action: "readCustomerTrail" })
    ? await customerTrail(ctx, c.id, page)
    : null;
  const browse = can(ctx.role, { action: "browseCustomers" });
  const erased = !!c.erasedAt;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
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
        <Data customer={c} />
        <div className="grid gap-8 md:gap-10">
          <section aria-labelledby="vehiculos" className="grid gap-4">
            <Heading id="vehiculos" count={vehicles.length}>
              Vehículos
            </Heading>
            {vehicles.length ? (
              <ul className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised sm:grid sm:grid-cols-[auto_minmax(0,1fr)]">
                {vehicles.map((v) => (
                  <li
                    key={v.id}
                    className="grid min-h-tap-lg content-center justify-items-start gap-2 px-4 py-3.5 sm:col-span-2 sm:grid-cols-subgrid sm:items-center sm:gap-x-5 sm:px-5"
                  >
                    <PlateBadge
                      size="sm"
                      plate={plateShown(v.plate, v.noPlate)}
                    />
                    <span className="min-w-0 font-semibold break-words">
                      {vehicleLine(v)}
                      {v.noPlate && (
                        <span className="block text-app-label font-normal text-ink-muted">
                          Sin placa
                        </span>
                      )}
                    </span>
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
                <p className="max-w-[44ch] text-app-label text-ink-muted">
                  Agregar vehículos llega con la próxima etapa.
                </p>
              </div>
            )}
          </section>
          {trail && (
            <section aria-labelledby="historial" className="grid gap-4">
              <Heading id="historial">Historial</Heading>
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
                    <span className="break-words">{trailLine(e)}</span>
                  </li>
                ))}
              </ol>
              <Pagination
                label="Páginas del historial"
                page={trail.page}
                pages={trail.pages}
                href={(p) =>
                  p === 1
                    ? `/app/clientes/${c.id}#historial`
                    : `/app/clientes/${c.id}?historial=${p}#historial`
                }
              />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Heading({
  id,
  count,
  children,
}: {
  id: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 id={id} className="font-display text-app-title font-extrabold">
        {children}
      </h2>
      {count !== undefined && (
        <p className="numeric text-app-label text-ink-muted">{count}</p>
      )}
    </div>
  );
}

// The data card: contacts only for the roles that see them; a mechanic gets the name alone (R12, answer 3).
function Data({ customer: c }: { customer: Customer }) {
  const k = c.contacts;
  const Kind = c.kind === "company" ? Buildings : User;
  return (
    <section
      aria-labelledby="datos"
      className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised"
    >
      <div className="flex items-center gap-3 border-b-2 border-border-strong bg-surface-paper px-5 py-3">
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-pill bg-surface-inverse text-ink-inverse"
        >
          <Kind weight="bold" className="size-5" />
        </span>
        <h2 id="datos" className="font-display text-app-title font-extrabold">
          Datos
        </h2>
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
            <Row term="Teléfono">
              <span className="numeric font-semibold">
                {phoneShown(k.phone)}
              </span>
              <span className="text-app-label text-ink-muted">
                {c.hasWhatsapp ? "Tiene WhatsApp" : "Sin WhatsApp"}
              </span>
              <span className="mt-2 flex flex-wrap gap-2">
                <a
                  href={`tel:${k.phone}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <Phone aria-hidden="true" weight="bold" />
                  Llamar
                </a>
                {c.hasWhatsapp && (
                  <a
                    href={whatsappLink(k.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    <WhatsappLogo aria-hidden="true" weight="bold" />
                    WhatsApp
                  </a>
                )}
              </span>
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
              ) : k.idType && k.idLast4 ? (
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
                <None>No la dio</None>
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
          </dl>
          <div className="px-5 py-4">
            <Since date={c.createdAt} />
          </div>
        </>
      )}
    </section>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-4">
      <dt className="text-app-label text-ink-muted">{term}</dt>
      <dd className="grid justify-items-start gap-0.5">{children}</dd>
    </div>
  );
}

const None = ({ children }: { children: React.ReactNode }) => (
  <span className="text-ink-muted">{children}</span>
);

function Since({ date }: { date: Date }) {
  return (
    <p className="text-app-label text-ink-muted">
      Cliente desde el {dateOf.format(date)}
    </p>
  );
}

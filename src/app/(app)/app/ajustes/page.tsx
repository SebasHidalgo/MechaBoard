import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { LiveRefresh } from "@/components/live/live";
import { CANTONS, cantonLabel } from "@/lib/costa-rica";
import { roleLabel } from "@/shared/roles";
import { carriedAnswer } from "@/server/actions/carry";
import { requireShopSession } from "@/server/auth/session";
import { shopDetails } from "@/server/modules/shops/admin";
import { liveSince, topics } from "@/shared/live";
import { ROLES, can } from "@/shared/permissions";
import { listTeam, ownOpenOrders } from "@/server/modules/shops/members";
import { HandOver } from "./equipo/_components/HandOver";
import { LeaveShop } from "./equipo/_components/LeaveShop";
import { ShopDetails } from "./ShopDetails";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { ShopShown } from "@/components/session-guard";
import { Region, RegionTitle } from "@/components/ui/region";

export const metadata: Metadata = {
  title: "Ajustes",
  robots: { index: false },
};
export const instant = false;

// Every role gets this page; each section shows by permission. Own settings: "Mi perfil".
export default async function Page({
  searchParams,
}: PageProps<"/app/ajustes">) {
  await connection();
  const since = liveSince();
  const { ctx, person } = await requireShopSession();
  const answer = await carriedAnswer(await searchParams);
  const role = ctx.role;
  const [shop, openOrders, team] = await Promise.all([
    shopDetails(ctx),
    ownOpenOrders(ctx),
    can(role, { action: "viewTeam" }) ? listTeam(ctx) : null,
  ]);
  const province = CANTONS.find((c) => c.code === shop.canton)?.province ?? "";
  const details = {
    name: shop.name,
    province,
    canton: shop.canton,
    phone: shop.phone,
    landlineWhatsapp: shop.landlineWhatsapp ? "on" : "",
  };
  const others =
    team?.members.filter((m) => m.profileId !== ctx.profileId) ?? [];

  return (
    <div className="grid gap-2">
      <ShopShown shopId={ctx.shopId} />
      {/* How many orders the person would leave. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        kinds={["reception"]}
      />
      <PageHeader
        title="Ajustes"
        lead={
          <>
            Los datos del taller, quién trabaja en él y lo que no tiene vuelta
            atrás. Sus datos personales están en{" "}
            <Link
              href="/app/perfil"
              className="py-3 font-semibold text-ink underline underline-offset-4"
            >
              Mi perfil
            </Link>
            .
          </>
        }
      />

      <div className="divide-y-2 divide-border-subtle">
        <Row
          title="Datos del taller"
          note="El nombre, la ubicación y el teléfono del taller."
        >
          <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6">
            {can(role, { action: "editShop" }) ? (
              <KeptForm
                owner={`${ctx.profileId}:${ctx.shopId}`}
                answer={answer}
                saved={details}
              >
                {/* Saved by another: the form says so (docs/forms.md, "Someone else's save"). */}
                <LiveRefresh
                  topic={topics.team(ctx.shopId)}
                  since={since}
                  kinds={["shop"]}
                />
                <ShopDetails
                  shopId={ctx.shopId}
                  now={{
                    values: details,
                    revision: shop.revision,
                    by: shop.updatedBy,
                  }}
                  me={ctx.profileId}
                />
              </KeptForm>
            ) : (
              <div className="grid gap-5">
                <dl className="grid gap-4 sm:grid-cols-3">
                  {[
                    ["Nombre", shop.name],
                    ["Ubicación", cantonLabel(shop.canton)],
                    [
                      "Teléfono",
                      shop.landlineWhatsapp
                        ? `${shop.phone} · fijo con WhatsApp`
                        : shop.phone,
                    ],
                  ].map(([term, value]) => (
                    <div key={term} className="grid content-start gap-0.5">
                      <dt className="text-app-label font-semibold text-ink-muted">
                        {term}
                      </dt>
                      <dd
                        className={
                          term === "Teléfono"
                            ? "numeric font-semibold"
                            : "font-semibold"
                        }
                      >
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <Notice>
                  Solo quienes tienen el rol Dueño o Administración pueden
                  cambiar estos datos.
                </Notice>
              </div>
            )}
          </div>
        </Row>

        {team && (
          <Row
            title="Equipo"
            note="Quién trabaja en el taller, con qué rol, y las invitaciones pendientes."
          >
            <div className="grid overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
              <dl className="grid grid-cols-2 divide-x-2 divide-border-subtle">
                {[
                  [team.members.length, "persona", "personas"],
                  [
                    team.invitations.length,
                    "invitación pendiente",
                    "invitaciones pendientes",
                  ],
                ].map(([n, one, many]) => (
                  <div
                    key={many}
                    className="flex flex-col-reverse gap-1 px-4 py-4 sm:px-6"
                  >
                    <dt className="text-app-label font-semibold text-ink-muted">
                      {n === 1 ? one : many}
                    </dt>
                    <dd className="font-display numeric text-app-figure font-extrabold">
                      {n}
                    </dd>
                  </div>
                ))}
              </dl>
              <Link
                href="/app/ajustes/equipo"
                className="group flex min-h-tap-lg items-center justify-between gap-3 border-t-2 border-border-strong bg-surface-paper px-4 font-display text-app-heading font-extrabold transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-sunken focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken sm:px-6"
              >
                Ver el equipo
                <CaretRight
                  aria-hidden="true"
                  weight="bold"
                  className="size-5 shrink-0"
                />
              </Link>
            </div>
          </Row>
        )}

        <Row
          title="Aviso para sus clientes"
          note="Qué datos suyos guarda el taller, para qué y por cuánto tiempo. El cliente lo abre desde su enlace; aquí se le puede enseñar."
        >
          <Link
            href="/app/ajustes/aviso"
            className="group flex min-h-tap-lg items-center justify-between gap-3 rounded-panel border-2 border-border-strong bg-surface-paper px-4 font-display text-app-heading font-extrabold transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-sunken focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken sm:px-6"
          >
            Ver el aviso
            <CaretRight
              aria-hidden="true"
              weight="bold"
              className="size-5 shrink-0"
            />
          </Link>
        </Row>

        <Row
          title="Zona delicada"
          danger
          note="Lo que se hace aquí cambia quién manda en el taller o su lugar en él. Siempre se le pregunta antes."
        >
          <div className="divide-y-2 divide-border-subtle rounded-panel border-2 border-danger bg-surface-raised">
            {role === "owner" && (
              <div className="grid gap-4 p-4 sm:p-6">
                <div className="grid gap-1">
                  <h3 className="font-display text-app-heading font-extrabold">
                    Traspasar el taller
                  </h3>
                  <p className="text-app-label text-ink-muted">
                    Otra persona pasa a tener el rol Dueño y usted se queda con
                    un rol menor.
                  </p>
                </div>
                <HandOver
                  shopId={ctx.shopId}
                  members={others.map((m) => ({
                    membershipId: m.id,
                    name: m.name,
                    owner: roleLabel("owner", m.roleForm).toLowerCase(),
                  }))}
                  stayOptions={ROLES.filter((r) =>
                    can(role, {
                      action: "handOver",
                      target: "mechanic",
                      stayAs: r,
                    }),
                  ).map((r) => ({
                    value: r,
                    label: roleLabel(r, person.roleForm),
                  }))}
                />
              </div>
            )}
            <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6">
              <div className="grid gap-1">
                <h3 className="font-display text-app-heading font-extrabold">
                  Dejar este taller
                </h3>
                <p className="text-app-label text-ink-muted">
                  Deja de ver sus órdenes y su equipo. Para volver, necesita una
                  invitación nueva.
                </p>
              </div>
              <LeaveShop
                lastOwner={role === "owner" && team?.owners === 1}
                feminine={person.roleForm === "feminine"}
                shopId={ctx.shopId}
                openOrders={openOrders}
              />
            </div>
          </div>
        </Row>
      </div>
    </div>
  );
}

// One setting: its name and what it is about on the left from 1024 px, above on narrower screens.
function Row({
  title,
  note,
  danger = false,
  children,
}: {
  title: string;
  note: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Region className="grid gap-4 py-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-10 lg:py-10">
      <div className="grid content-start gap-1.5">
        <RegionTitle
          className={cn(
            "font-display text-app-title font-extrabold",
            danger && "text-danger",
          )}
        >
          {title}
        </RegionTitle>
        <p className="max-w-[48ch] text-app-label text-ink-muted">{note}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </Region>
  );
}

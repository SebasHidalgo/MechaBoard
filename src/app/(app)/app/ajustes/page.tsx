import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CANTONS, cantonLabel } from "@/lib/costa-rica";
import { roleLabel } from "@/server/auth/rules";
import { requireShopSession } from "@/server/auth/session";
import { withShop } from "@/server/db";
import { ROLES, can } from "@/server/db/permissions";
import { listTeam } from "@/server/modules/shops/members";
import { HandOver, LeaveShop } from "./equipo/Team";
import { ShopDetails } from "./ShopDetails";

export const metadata: Metadata = {
  title: "Ajustes",
  robots: { index: false },
};
export const instant = false;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

// The shop's settings, for every role: each section shows by permission, and every action
// checks it again on the server. The person's own settings are in "Mi perfil".
export default async function Page() {
  await connection();
  const { ctx } = await requireShopSession();
  const role = ctx.role;
  const [shop, team] = await Promise.all([
    withShop(ctx, (db) =>
      db.shop.findUniqueOrThrow({
        where: { id: ctx.shopId },
        select: { name: true, canton: true, phone: true },
      }),
    ),
    can(role, { action: "viewTeam" }) ? listTeam(ctx) : null,
  ]);
  const province = CANTONS.find((c) => c.code === shop.canton)?.province ?? "";
  const others =
    team?.members.filter((m) => m.profileId !== ctx.profileId) ?? [];

  return (
    <div className="mx-auto grid max-w-2xl gap-8">
      <header>
        <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
          {shop.name}
        </p>
        <h1 className="mt-1 font-display text-app-hero font-black font-stretch-88%">
          Ajustes
        </h1>
        <p className="mt-2 text-ink-muted">
          Los datos del taller, quién trabaja en él y lo que no tiene vuelta
          atrás. Lo suyo, en Mi perfil.
        </p>
      </header>

      <section
        aria-labelledby="details-title"
        className="grid gap-4 rounded-panel border-3 border-border-strong bg-surface-raised p-4 sm:p-6"
      >
        <h2
          id="details-title"
          className="font-display text-app-title font-black font-stretch-88%"
        >
          Datos del taller
        </h2>
        {can(role, { action: "editShop" }) ? (
          <ShopDetails
            shopId={ctx.shopId}
            initial={{
              name: shop.name,
              province,
              canton: shop.canton,
              phone: shop.phone,
            }}
          />
        ) : (
          <>
            <dl className="grid gap-3">
              {[
                ["Nombre", shop.name],
                ["Ubicación", cantonLabel(shop.canton)],
                ["Teléfono", shop.phone],
              ].map(([term, value]) => (
                <div key={term} className="grid gap-0.5">
                  <dt className="text-app-label font-semibold text-ink-muted">
                    {term}
                  </dt>
                  <dd className={term === "Teléfono" ? "numeric" : undefined}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-app-label text-ink-muted">
              Solo el dueño y la administración cambian estos datos.
            </p>
          </>
        )}
      </section>

      {team && (
        <section aria-labelledby="team-title">
          <Link
            href="/app/ajustes/equipo"
            className="group flex min-h-11 items-center gap-4 rounded-panel border-3 border-border-strong bg-surface-raised p-4 transition-colors duration-(--duration-fast) hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus sm:p-6"
          >
            <span className="grid flex-1 gap-1">
              <h2
                id="team-title"
                className="font-display text-app-title font-black font-stretch-88%"
              >
                Equipo
              </h2>
              <span className="numeric text-ink-muted">
                {plural(team.members.length, "persona", "personas")} ·{" "}
                {plural(
                  team.invitations.length,
                  "invitación pendiente",
                  "invitaciones pendientes",
                )}
              </span>
            </span>
            <ChevronRight
              aria-hidden="true"
              strokeWidth={2.5}
              className="size-6 shrink-0 transition-transform duration-(--duration-fast) group-hover:translate-x-0.5"
            />
          </Link>
        </section>
      )}

      <section
        aria-labelledby="danger-title"
        className="overflow-hidden rounded-panel border-3 border-danger bg-surface-raised"
      >
        <div aria-hidden="true" className="h-1.5 hazard" />
        <div className="grid gap-6 p-4 sm:p-6">
          <div className="grid gap-1">
            <h2
              id="danger-title"
              className="font-display text-app-title font-black text-danger font-stretch-88%"
            >
              Zona delicada
            </h2>
            <p className="text-app-label text-ink-muted">
              Lo que se hace aquí cambia quién manda en el taller o su lugar en
              él. Siempre se le pregunta antes.
            </p>
          </div>
          {role === "owner" && (
            <div className="grid gap-3 border-t-2 border-border-subtle pt-5">
              <h3 className="font-bold">Traspasar el taller</h3>
              <p className="text-app-label text-ink-muted">
                Otra persona pasa a ser dueña y usted se queda con un rol menor.
              </p>
              <HandOver
                members={others.map((m) => ({
                  membershipId: m.id,
                  name: m.name,
                }))}
                stayOptions={ROLES.filter((r) =>
                  can(role, {
                    action: "handOver",
                    target: "mechanic",
                    stayAs: r,
                  }),
                ).map((r) => ({ value: r, label: roleLabel(r) }))}
              />
            </div>
          )}
          <div className="grid gap-3 border-t-2 border-border-subtle pt-5">
            <h3 className="font-bold">Dejar este taller</h3>
            <p className="text-app-label text-ink-muted">
              Deja de ver sus órdenes y su equipo. Para volver, necesita una
              invitación nueva.
            </p>
            <LeaveShop
              lastOwner={role === "owner" && team?.owners === 1}
              shopId={ctx.shopId}
            />
          </div>
        </div>
      </section>
    </div>
  );
}

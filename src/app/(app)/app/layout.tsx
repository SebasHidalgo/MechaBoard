import { connection } from "next/server";
import { can } from "@/shared/permissions";
import { roleLabel } from "@/shared/roles";
import { type ShopSessionMissing, shopSession } from "@/server/auth/session";
import { LiveProvider, LiveRefresh } from "@/components/live/live";
import { draftCount } from "@/server/modules/receptions/receptions";
import { liveSince, topics } from "@/shared/live";
import { Detour } from "../Detour";
import { CreatedToast } from "./CreatedToast";
import { Identity } from "./Identity";
import { ShellHeader } from "./ShellHeader";
import { TabBar, type NavItem } from "../SectionNav";
import { AnonymousAnalytics } from "./AnonymousAnalytics";

// Reads the session per request.
export const instant = false;

// No shop context: a link, not a redirect (docs/tenancy.md); the words never assume a shop was had.
const DETOURS: Record<
  ShopSessionMissing["reason"],
  { title: string; lead: string; cta: string }
> = {
  signed_out: {
    title: "Su sesión terminó",
    lead: "Entre de nuevo para seguir.",
    cta: "Entrar",
  },
  no_shop_chosen: {
    title: "Elija su taller",
    lead: "Elija con cuál de sus talleres sigue.",
    cta: "Elegir taller",
  },
  no_shops: {
    title: "Usted no tiene un taller",
    lead: "Esta cuenta no es parte de ningún taller.",
    cta: "Seguir",
  },
};

export default async function ShellLayout({ children }: LayoutProps<"/app">) {
  await connection();
  const since = liveSince();
  const found = await shopSession();
  if (!found.ok)
    return (
      <>
        <AnonymousAnalytics />
        <Detour {...DETOURS[found.reason]} href={found.to} />
      </>
    );
  const s = found.session;
  const shop = (m: (typeof s.memberships)[number]) => ({
    shopId: m.shopId,
    shopName: m.shopName,
    roleLabel: roleLabel(m.role, s.person.roleForm),
  });
  const receives = can(s.ctx.role, { action: "receiveVehicles" });
  const inProgress = receives ? await draftCount(s.ctx) : 0;
  const items: NavItem[] = [
    {
      href: "/app",
      label: "Pizarra",
      icon: "board",
      exact: true,
      also: ["/app/ordenes"],
    },
    // The most-used screen (F2-F), right after the board; a mechanic does not receive.
    ...(receives
      ? [
          {
            href: "/app/recibir",
            label: "Recibir",
            icon: "receive",
            count: inProgress,
          } satisfies NavItem,
        ]
      : []),
    // A mechanic reaches a vehicle through its reception (docs/f2.md, F2-D).
    ...(can(s.ctx.role, { action: "browseCustomers" })
      ? [
          {
            href: "/app/clientes",
            label: "Clientes",
            icon: "customers",
            also: ["/app/vehiculos"],
          } satisfies NavItem,
        ]
      : []),
    { href: "/app/ajustes", label: "Ajustes", icon: "settings" },
  ];
  return (
    <LiveProvider
      key={s.ctx.profileId}
      person={s.ctx.profileId}
      shop={s.ctx.shopId}
      role={s.ctx.role}
      roleName={roleLabel(s.ctx.role, s.person.roleForm)}
      since={since}
    >
      {/* A draft started, gone or received anywhere in the shop: the count on «Recibir». */}
      {receives && (
        <LiveRefresh
          topic={topics.receptions(s.ctx.shopId)}
          since={since}
          kinds={["draft"]}
        />
      )}
      <div className="flex min-h-svh flex-col">
        <Identity profileId={s.ctx.profileId} shopId={s.ctx.shopId} />
        <ShellHeader
          active={shop(s.active)}
          shops={s.memberships.map(shop)}
          person={s.person}
          nav={items}
        />
        {/* One centred column at every width; phones keep room for the tab bar. */}
        <main className="mx-auto w-full max-w-(--shell) min-w-0 flex-1 px-4 pt-6 pb-28 sm:px-6 md:pt-10 md:pb-16 lg:px-8">
          <CreatedToast shopId={s.active.shopId} shopName={s.active.shopName} />
          {children}
        </main>
        {/* Recibir's steps keep «Atrás» and «Seguir» at the thumb instead; a mechanic's notice there keeps the bar. */}
        <TabBar
          items={items}
          from="md"
          hiddenUnder={receives ? ["/app/recibir"] : []}
        />
      </div>
    </LiveProvider>
  );
}

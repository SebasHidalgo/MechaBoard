import { connection } from "next/server";
import { MAX_OWNED_SHOPS } from "@/server/auth/rules";
import { roleLabel } from "@/shared/roles";
import { type ShopSessionMissing, shopSession } from "@/server/auth/session";
import { Detour } from "../Detour";
import { CreatedNote } from "./CreatedNote";
import { ShellHeader } from "./ShellHeader";
import { ShellNav, type NavItem } from "./ShellNav";

// Reads the session per request.
export const instant = false;

// The shell around every screen of the app: header with the shop and the person, sections nav.
// Every role has Ajustes; inside, each section is shown by permission and checked on the server.
// Without a shop context the shell says where to go, with a link: the page's own redirect would
// stream and need the scripts. The proxy and /auth/destino send most people on before this.
const DETOURS: Record<
  ShopSessionMissing["reason"],
  { eyebrow: string; title: string; lead: string; cta: string }
> = {
  signed_out: {
    eyebrow: "Entrar",
    title: "Su sesión terminó",
    lead: "Entre de nuevo para seguir.",
    cta: "Entrar",
  },
  no_profile: {
    eyebrow: "Primera vez",
    title: "Antes, su nombre",
    lead: "Para seguir, díganos cómo se llama.",
    cta: "Seguir",
  },
  no_shop_chosen: {
    eyebrow: "Sus talleres",
    title: "Elija su taller",
    lead: "El taller que tenía abierto ya no está en su cuenta. Elija con cuál sigue.",
    cta: "Elegir taller",
  },
  no_shops: {
    eyebrow: "Su taller",
    title: "Ya no tiene un taller",
    lead: "Ya no forma parte del taller que tenía abierto. Puede crear uno nuevo.",
    cta: "Crear su taller",
  },
};

export default async function ShellLayout({ children }: LayoutProps<"/app">) {
  await connection();
  const found = await shopSession();
  if (!found.ok) return <Detour {...DETOURS[found.reason]} href={found.to} />;
  const s = found.session;
  const shop = (m: (typeof s.memberships)[number]) => ({
    shopId: m.shopId,
    shopName: m.shopName,
    roleLabel: roleLabel(m.role, s.person.roleForm),
  });
  const owned = s.memberships.filter((m) => m.role === "owner").length;
  const items: NavItem[] = [
    { href: "/app", label: "Inicio", icon: "home" },
    { href: "/app/ajustes", label: "Ajustes", icon: "settings" },
  ];
  return (
    <div className="flex min-h-svh flex-col">
      <ShellHeader
        active={shop(s.active)}
        shops={s.memberships.map(shop)}
        person={s.person}
        canCreate={owned < MAX_OWNED_SHOPS}
      />
      <div className="mx-auto flex w-full max-w-page flex-1">
        <ShellNav items={items} />
        <main className="min-w-0 flex-1 px-4 pt-6 pb-28 lg:px-10 lg:pt-10 lg:pb-12">
          <CreatedNote shopId={s.active.shopId} shopName={s.active.shopName} />
          {children}
        </main>
      </div>
    </div>
  );
}

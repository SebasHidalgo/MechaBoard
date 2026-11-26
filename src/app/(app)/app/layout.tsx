import { connection } from "next/server";
import { MAX_OWNED_SHOPS } from "@/server/auth/rules";
import { roleLabel } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { ShellHeader } from "./ShellHeader";
import { ShellNav, type NavItem } from "./ShellNav";

// Reads the session per request.
export const instant = false;

// The shell around every screen of the app: header with the shop and the person, sections nav.
// Every role has Ajustes; inside, each section is shown by permission and checked on the server.
export default async function ShellLayout({ children }: LayoutProps<"/app">) {
  await connection();
  const s = await requireShopSession();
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
          {children}
        </main>
      </div>
    </div>
  );
}

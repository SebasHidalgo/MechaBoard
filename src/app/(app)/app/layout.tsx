import { connection } from "next/server";
import { MAX_OWNED_SHOPS, ROLE_LABEL } from "@/server/auth/rules";
import { requireShopSession } from "@/server/auth/session";
import { ShellHeader } from "./ShellHeader";
import { ShellNav } from "./ShellNav";

// Reads the session per request.
export const instant = false;

// The shell around every screen of the app: header with the shop and the person, sections nav.
export default async function ShellLayout({ children }: LayoutProps<"/app">) {
  await connection();
  const s = await requireShopSession();
  const shop = (m: (typeof s.memberships)[number]) => ({
    shopId: m.shopId,
    shopName: m.shopName,
    roleLabel: ROLE_LABEL[m.role],
  });
  const owned = s.memberships.filter((m) => m.role === "owner").length;
  return (
    <div className="flex min-h-svh flex-col">
      <ShellHeader
        active={shop(s.active)}
        shops={s.memberships.map(shop)}
        person={s.person}
        canCreate={owned < MAX_OWNED_SHOPS}
      />
      <div className="mx-auto flex w-full max-w-page flex-1">
        <ShellNav />
        <main className="min-w-0 flex-1 px-4 pt-6 pb-12 lg:px-10 lg:pt-10">
          {children}
        </main>
      </div>
    </div>
  );
}

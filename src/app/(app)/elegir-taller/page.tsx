import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ROLE_LABEL } from "@/server/auth/rules";
import { currentUser } from "@/server/auth/session";
import { membershipsOf } from "@/server/db/identity";
import { AuthFrame } from "../AuthFrame";
import { SignOutButton } from "../SignOutButton";

export const metadata: Metadata = {
  title: "Elegir taller",
  robots: { index: false },
};
export const instant = false;

export default async function Page() {
  await connection();
  const user = await currentUser();
  if (!user) redirect("/entrar?next=/elegir-taller");
  const shops = await membershipsOf(user.id);
  if (shops.length < 2) redirect(shops.length ? "/app" : "/crear-taller");
  return (
    <AuthFrame
      eyebrow={`Sus talleres · ${shops.length}`}
      title="¿En cuál taller entra?"
      lead={<p>Después puede cambiar de taller desde su nombre, arriba.</p>}
    >
      <ul className="grid gap-3">
        {shops.map((s) => (
          <li key={s.shopId}>
            <form action="/auth/taller" method="post">
              <input type="hidden" name="shopId" value={s.shopId} />
              <button
                type="submit"
                className="group flex min-h-tap-lg w-full cursor-pointer items-center gap-3 rounded-control border-3 border-border-strong bg-surface-raised px-4 py-3 text-left transition-colors duration-(--duration-fast) ease-standard hover:bg-accent focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-app-title font-black font-stretch-88%">
                    {s.shopName}
                  </span>
                  <span className="mt-1 block text-app-label font-semibold text-ink-muted group-hover:text-ink">
                    {ROLE_LABEL[s.role]}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  strokeWidth={2.5}
                  className="size-6 shrink-0"
                />
              </button>
            </form>
          </li>
        ))}
      </ul>
      <SignOutButton />
    </AuthFrame>
  );
}

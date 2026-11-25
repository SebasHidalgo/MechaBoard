import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { ROLE_LABEL } from "@/server/auth/rules";
import { currentUser } from "@/server/auth/session";
import { membershipsOf } from "@/server/db/identity";
import { chooseShop } from "../actions";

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
    <>
      <h1 className="font-display text-[2rem] leading-none font-black tracking-tight">
        ¿En qué taller?
      </h1>
      <p className="mt-2 text-ink-muted">
        Usted es parte de {shops.length} talleres.
      </p>
      <ul className="mt-8 grid gap-3">
        {shops.map((s) => (
          <li key={s.shopId}>
            <form action={chooseShop}>
              <input type="hidden" name="shopId" value={s.shopId} />
              <Button
                type="submit"
                variant="outline"
                size="lg"
                className="h-auto w-full justify-between py-3 text-left"
              >
                <span className="truncate">{s.shopName}</span>
                <span className="text-app-label font-semibold text-ink-muted">
                  {ROLE_LABEL[s.role]}
                </span>
              </Button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}

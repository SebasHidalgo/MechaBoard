import type { Metadata } from "next";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { ROLE_LABEL } from "@/server/auth/rules";
import { requireShopContext } from "@/server/auth/session";
import { withShop } from "@/server/db";
import { signOut } from "../actions";

export const metadata: Metadata = {
  title: "Su taller",
  robots: { index: false },
};
export const instant = false;

// Placeholder home: proves the page runs inside the active shop's context.
export default async function Page() {
  await connection();
  const ctx = await requireShopContext();
  const shop = await withShop(ctx, (db) =>
    db.shop.findUniqueOrThrow({
      where: { id: ctx.shopId },
      select: { name: true, canton: true },
    }),
  );
  return (
    <>
      <p className="text-app-label font-semibold text-ink-muted">
        {ROLE_LABEL[ctx.role]}
      </p>
      <h1 className="mt-1 font-display text-[2rem] leading-none font-black tracking-tight">
        {shop.name}
      </h1>
      {shop.canton && <p className="mt-2 text-ink-muted">{shop.canton}</p>}
      <div className="mt-8 rounded-control border-2 border-border-strong bg-surface-raised p-4">
        <p className="font-semibold">Aquí va a estar la pizarra de órdenes.</p>
        <p className="mt-1 text-ink-muted">
          Su taller ya está creado. Lo próximo: recibir el primer carro.
        </p>
      </div>
      <form action={signOut} className="mt-8">
        <Button type="submit" variant="ghost" size="sm">
          Salir
        </Button>
      </form>
    </>
  );
}

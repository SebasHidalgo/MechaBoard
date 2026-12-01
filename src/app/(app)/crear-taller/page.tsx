import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { MAX_OWNED_SHOPS, safeNext } from "@/server/auth/rules";
import { newFormToken } from "@/server/actions/once";
import { roleLabel } from "@/shared/roles";
import { currentUser } from "@/server/auth/session";
import { profileOf } from "@/server/modules/people/profile";
import { membershipsOf } from "@/server/modules/shops/create";
import { AuthFrame } from "../AuthFrame";
import { NameFirst } from "../Detour";
import { SignOutButton } from "../SignOutButton";
import { CreateShop } from "./CreateShop";
import { Notice } from "@/components/ui/notice";

export const metadata: Metadata = {
  title: "Crear su taller",
  robots: { index: false },
};
export const instant = false;

export default async function Page({
  searchParams,
}: PageProps<"/crear-taller">) {
  await connection();
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  const user = await currentUser();
  if (!user) redirect("/entrar?next=/crear-taller");
  const [me, memberships] = await Promise.all([
    profileOf(user.id),
    membershipsOf(user.id),
  ]);
  if (!me)
    return (
      <NameFirst
        next={
          next === "/app"
            ? "/crear-taller"
            : `/crear-taller?next=${encodeURIComponent(next)}`
        }
      />
    );
  const owned = memberships.filter((m) => m.role === "owner").length;
  if (owned >= MAX_OWNED_SHOPS) {
    // The board shows the shops the person already has (their keys open them), not an empty sign.
    const shops = memberships.map((m) => ({
      shopId: m.shopId,
      shopName: m.shopName,
      roleLabel: roleLabel(m.role, me.roleForm),
    }));
    return (
      <AuthFrame
        scene={{ step: "elegir", shops, next }}
        eyebrow="Nuevo taller"
        title="Ya tiene el máximo de talleres"
      >
        <Notice className="mb-5">
          Por ahora cada persona puede tener hasta {MAX_OWNED_SHOPS} talleres a
          su nombre, y usted ya tiene {owned}.
        </Notice>
        <Button asChild size="lg" className="w-full">
          <Link href="/app">Volver a su taller</Link>
        </Button>
      </AuthFrame>
    );
  }
  const hasShops = memberships.length > 0;
  return (
    <CreateShop
      formToken={newFormToken()}
      next={next}
      eyebrow={owned ? "Nuevo taller" : "Primera vez · su taller"}
      footer={
        hasShops ? (
          <Button asChild variant="ghost" size="sm" className="mt-3 w-full">
            <Link href="/app">Volver a su taller</Link>
          </Button>
        ) : (
          <SignOutButton />
        )
      }
    />
  );
}

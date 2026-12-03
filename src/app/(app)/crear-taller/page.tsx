import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { safeNext } from "@/server/auth/rules";
import { newFormToken } from "@/server/actions/once";
import { currentUser } from "@/server/auth/session";
import { profileOf } from "@/server/modules/people/profile";
import { membershipsOf } from "@/server/modules/shops/create";
import { NameFirst } from "../Detour";
import { SignOutButton } from "../SignOutButton";
import { CreateShop } from "./CreateShop";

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
  const hasShops = memberships.length > 0;
  return (
    <CreateShop
      formToken={newFormToken()}
      next={next}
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

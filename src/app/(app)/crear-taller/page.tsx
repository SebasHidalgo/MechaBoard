import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { MAX_OWNED_SHOPS } from "@/server/auth/rules";
import { currentUser } from "@/server/auth/session";
import {
  membershipsOf,
  ownedShopCount,
  profileExists,
} from "@/server/db/identity";
import { AuthFrame } from "../AuthFrame";
import { SignOutButton } from "../SignOutButton";
import { CreateShop } from "./CreateShop";

export const metadata: Metadata = {
  title: "Crear su taller",
  robots: { index: false },
};
export const instant = false;

export default async function Page() {
  await connection();
  const user = await currentUser();
  if (!user) redirect("/entrar?next=/crear-taller");
  if (!(await profileExists(user.id)))
    redirect("/entrar/nombre?next=/crear-taller");
  const owned = await ownedShopCount(user.id);
  if (owned >= MAX_OWNED_SHOPS)
    return (
      <AuthFrame
        eyebrow="Nuevo taller"
        title="Ya tiene el máximo de talleres"
        lead={
          <p>
            Por ahora cada persona puede tener hasta {MAX_OWNED_SHOPS} talleres
            a su nombre, y usted ya tiene {owned}.
          </p>
        }
      >
        <Button asChild size="lg" className="w-full">
          <Link href="/app">Volver a su taller</Link>
        </Button>
      </AuthFrame>
    );
  return (
    <AuthFrame
      eyebrow={owned ? "Nuevo taller" : "Primera vez · su taller"}
      title="Su taller en Llave"
      lead={<p>Tres datos y listo. Usted queda como dueño.</p>}
    >
      <CreateShop />
      {(await membershipsOf(user.id)).length > 0 ? (
        <Button asChild variant="ghost" size="sm" className="mt-3 w-full">
          <Link href="/app">Volver a su taller</Link>
        </Button>
      ) : (
        <SignOutButton />
      )}
    </AuthFrame>
  );
}

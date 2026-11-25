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

// One key per shop on the board; the keys are the buttons (they post to /auth/taller).
export default async function Page() {
  await connection();
  const user = await currentUser();
  if (!user) redirect("/entrar?next=/elegir-taller");
  const shops = await membershipsOf(user.id);
  if (shops.length < 2) redirect(shops.length ? "/app" : "/crear-taller");
  return (
    <AuthFrame
      scene={{
        step: "elegir",
        shops: shops.map((s) => ({
          shopId: s.shopId,
          shopName: s.shopName,
          roleLabel: ROLE_LABEL[s.role],
        })),
      }}
      eyebrow={`Sus talleres · ${shops.length}`}
      title="¿En cuál taller entra?"
      lead={
        <p>
          Tome la llave del taller en el tablero. Ya adentro, puede cambiar de
          taller tocando el nombre del taller en la barra de arriba.
        </p>
      }
    >
      <SignOutButton />
    </AuthFrame>
  );
}

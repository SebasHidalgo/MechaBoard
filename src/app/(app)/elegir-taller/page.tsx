import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { roleLabel } from "@/shared/roles";
import { safeNext } from "@/server/auth/rules";
import { currentUser } from "@/server/auth/session";
import { profileOf } from "@/server/modules/people/profile";
import { membershipsOf } from "@/server/modules/shops/create";
import { AuthFrame } from "../AuthFrame";
import { ChooserList } from "../board/ChooserKeys";
import { Detour } from "../Detour";
import { SignOutButton } from "../SignOutButton";

export const metadata: Metadata = {
  title: "Elegir taller",
  robots: { index: false },
};
export const instant = false;

// One key per shop on the board, or a list on phones; both post to /auth/taller.
export default async function Page({
  searchParams,
}: PageProps<"/elegir-taller">) {
  await connection();
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  const user = await currentUser();
  if (!user) redirect("/entrar?next=/elegir-taller");
  const [shops, me] = await Promise.all([
    membershipsOf(user.id),
    profileOf(user.id),
  ]);
  // Nothing to choose: a notice with the way on (a redirect from here would need the scripts).
  if (!shops.length)
    return (
      <Detour
        title="Todavía no tiene un taller"
        lead="Cree el suyo para empezar."
        href={
          next === "/app"
            ? "/crear-taller"
            : `/crear-taller?next=${encodeURIComponent(next)}`
        }
        cta="Crear su taller"
      />
    );
  if (shops.length === 1)
    return (
      <Detour
        title="Usted tiene un solo taller"
        lead="No hay que elegir: entre directo."
        href={next}
        cta={`Entrar a ${shops[0].shopName}`}
      />
    );
  const choices = shops.map((s) => ({
    shopId: s.shopId,
    shopName: s.shopName,
    roleLabel: roleLabel(s.role, me?.roleForm),
  }));
  return (
    <AuthFrame
      scene={{ step: "elegir", next, shops: choices }}
      title="¿En cuál taller entra?"
      lead={
        <p>
          <span className="lg:hidden">Toque el taller.</span>
          <span className="max-lg:hidden">
            Tome la llave del taller en el tablero.
          </span>{" "}
          Ya adentro, puede cambiar de taller tocando su nombre en la barra de
          arriba.
        </p>
      }
    >
      <ChooserList shops={choices} next={next} />
      <SignOutButton />
    </AuthFrame>
  );
}

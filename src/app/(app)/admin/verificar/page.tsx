import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { listedAdmin } from "@/server/modules/admin/access";
import { Detour } from "../../Detour";
import { CodeForm } from "../CodeForm";

export const metadata: Metadata = {
  title: "Su código de seguridad",
  robots: { index: false, follow: false },
};
export const instant = false;

const inside = (next: unknown) =>
  typeof next === "string" && /^\/admin(\/[a-z-]*)?$/.test(next)
    ? next
    : "/admin";

// The second factor on the way into Administración (amendment 2).
export default async function Page({
  searchParams,
}: PageProps<"/admin/verificar">) {
  await connection();
  const next = inside((await searchParams).next);
  const found = await listedAdmin(`/admin/verificar?next=${next}`);
  if (!found.ok) {
    if (!found.to) notFound();
    return (
      <Detour
        title="Su sesión terminó"
        lead="Entre de nuevo para seguir."
        href={found.to}
        cta="Entrar"
      />
    );
  }
  if (!found.factors.length)
    return (
      <Detour
        title="Primero, su segundo factor"
        lead="Administración pide un código de una app autenticadora. Configúrela una vez y listo."
        href="/admin/seguridad"
        cta="Configurar"
      />
    );
  if (found.user.aal === "aal2")
    return (
      <Detour
        title="Ya puede seguir"
        lead="Esta sesión ya tiene su segundo factor."
        href={next}
        cta="Seguir"
      />
    );
  return <CodeForm mode="check" next={next} />;
}

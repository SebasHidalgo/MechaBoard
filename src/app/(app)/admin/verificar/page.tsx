import type { Metadata } from "next";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { carriedAnswer } from "@/server/actions/carry";
import { listedAdmin } from "@/server/modules/admin/access";
import { Detour } from "../../Detour";
import { CodeForm } from "../CodeForm";
import { NotFoundPage } from "@/components/page-answers";

export const metadata: Metadata = {
  title: "Código de seguridad",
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
  const params = await searchParams;
  const next = inside(params.next);
  const found = await listedAdmin(`/admin/verificar?next=${next}`);
  if (!found.ok) {
    if (!found.to) return <NotFoundPage />;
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
  return (
    <KeptForm
      owner={found.user.id}
      answer={await carriedAnswer(params)}
      keep={false}
      ask={false}
    >
      <CodeForm mode="check" next={next} />
    </KeptForm>
  );
}

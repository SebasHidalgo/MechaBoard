import type { Metadata } from "next";
import { connection } from "next/server";
import { adminSession } from "@/server/modules/admin/access";
import { profileOf } from "@/server/modules/people/profile";
import { Detour } from "../../Detour";
import { AdminFrame } from "../AdminFrame";
import { NotFoundPage } from "@/components/page-answers";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};
export const instant = false;

// Administración (R11): only a listed admin with the second factor; for anyone else the page does not exist.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) {
    if (!gate.to) return <NotFoundPage />;
    return gate.to.startsWith("/admin/seguridad") ? (
      <Detour
        title="Primero, su segundo factor"
        lead="Administración pide un código de una app autenticadora. Configúrela una vez y listo."
        href={gate.to}
        cta="Configurar"
      />
    ) : gate.to.startsWith("/admin/verificar") ? (
      <Detour
        title="Su código de seguridad"
        lead="Para entrar a Administración, escriba el código de su app autenticadora."
        href={gate.to}
        cta="Escribir el código"
      />
    ) : (
      <Detour
        title="Su sesión terminó"
        lead="Entre de nuevo para seguir."
        href={gate.to}
        cta="Entrar"
      />
    );
  }
  const me = await profileOf(gate.user.id);
  const name = me?.name ?? gate.user.email ?? "";
  return (
    <AdminFrame person={{ name, email: gate.user.email }}>
      {children}
    </AdminFrame>
  );
}

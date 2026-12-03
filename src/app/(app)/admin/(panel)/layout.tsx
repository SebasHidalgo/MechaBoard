import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { brand } from "@/lib/brand";
import { adminSession } from "@/server/modules/admin/access";
import { profileOf } from "@/server/modules/people/profile";
import { Detour } from "../../Detour";
import { AdminNav } from "./AdminNav";

export const metadata: Metadata = {
  title: "Administración",
  robots: { index: false, follow: false },
};
export const instant = false;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toLocaleUpperCase("es"))
    .join("");

// Administración (R11): only a listed admin with the second factor; for anyone else the page does not exist.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) {
    if (!gate.to) notFound();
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
    <div className="flex min-h-svh flex-col">
      <header className="surface-inverse sticky top-0 z-sticky">
        <div className="mx-auto flex h-16 max-w-page items-center gap-3 px-4 lg:px-8">
          <span className="hidden font-display text-[1.5rem] leading-none font-black text-accent font-stretch-125% lg:inline">
            {brand.name}
          </span>
          <span
            aria-hidden="true"
            className="hidden h-7 w-0.5 bg-border-inverse lg:block"
          />
          <p className="min-w-0 truncate font-display text-app-title font-black font-stretch-88%">
            Administración
          </p>
          <Link
            href="/admin/seguridad"
            aria-label={`${name}: su seguridad y su sesión`}
            className="ml-auto grid size-11 shrink-0 place-items-center rounded-full bg-accent font-display font-black text-accent-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus-inverse"
          >
            {initials(name) || "?"}
          </Link>
        </div>
        <div className="h-1.5 hazard" aria-hidden="true" />
      </header>
      <AdminNav variant="tabs" />
      <div className="mx-auto flex w-full max-w-page flex-1">
        <aside className="hidden w-60 shrink-0 border-r-3 border-border-strong py-8 pr-5 pl-8 lg:block">
          <AdminNav variant="rail" />
          <p className="mt-6 text-app-label text-ink-muted">
            Solo datos de la plataforma: ningún carro, cliente ni orden de un
            taller.
          </p>
        </aside>
        <main className="min-w-0 flex-1 px-4 pt-6 pb-16 lg:px-10 lg:pt-10">
          {children}
        </main>
      </div>
    </div>
  );
}

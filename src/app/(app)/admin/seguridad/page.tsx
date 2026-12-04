import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { enrolFactor } from "@/server/auth/mfa";
import { listedAdmin } from "@/server/modules/admin/access";
import { AuthFrame } from "../../AuthFrame";
import { Detour } from "../../Detour";
import { SignOutButton } from "../../SignOutButton";
import { CodeForm } from "../CodeForm";
import { date } from "../(panel)/parts";

export const metadata: Metadata = {
  title: "Su seguridad",
  robots: { index: false, follow: false },
};
export const instant = false;

const NAMES = ["Celular", "Respaldo"];
const nameFor = (taken: string[]) =>
  [...NAMES, ...[3, 4, 5, 6, 7, 8].map((n) => `App ${n}`)].find(
    (n) => !taken.includes(n),
  ) ?? `App ${Date.now()}`;

// Administración's second factor (amendment 2): the apps, and a new one by its QR.
export default async function Page({
  searchParams,
}: PageProps<"/admin/seguridad">) {
  await connection();
  const found = await listedAdmin("/admin/seguridad");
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
  const { user, factors } = found;
  // Another app needs the code of one already set up first; Auth asks the same.
  if (factors.length && user.aal !== "aal2")
    return (
      <Detour
        title="Su código de seguridad"
        lead="Para ver o agregar sus apps autenticadoras, escriba primero el código de una."
        href="/admin/verificar?next=/admin/seguridad"
        cta="Escribir el código"
      />
    );
  if ((await searchParams).nueva) {
    // A GET that enrols: the QR comes only now, too big to carry anywhere else; an unconfirmed one is replaced.
    const made = await enrolFactor(nameFor(factors.map((f) => f.name)));
    return <CodeForm mode="enrol" {...made} />;
  }
  const two = factors.length >= 2;
  return (
    <AuthFrame
      scene={{ step: "entrar" }}
      title={factors.length ? "Su seguridad" : "Configure su segundo factor"}
      lead={
        <p>
          {factors.length
            ? "Para entrar a Administración, además del correo, se pide un código de una de estas apps."
            : "Administración pide, además del correo, un código de 6 dígitos de una app autenticadora en su celular. Se configura una vez."}
        </p>
      }
    >
      {factors.length > 0 && (
        <ul className="mb-5 divide-y-2 divide-border-subtle rounded-control border-3 border-border-strong">
          {factors.map((f) => (
            <li key={f.id} className="px-4 py-3">
              <p className="font-bold">{f.name || "App autenticadora"}</p>
              <p className="text-app-label text-ink-muted">
                Desde el {date(f.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {!two && (
        <Notice className="mb-5">
          {factors.length
            ? "Agregue una segunda app de respaldo, por ejemplo en su gestor de contraseñas. Si pierde el celular, entra con ella."
            : "Después, agregue una segunda de respaldo, por ejemplo en su gestor de contraseñas: si pierde el celular, entra con ella."}
        </Notice>
      )}
      <div className="grid gap-3">
        <Button
          asChild
          size="lg"
          variant={two ? "outline" : "primary"}
          className="w-full"
        >
          {/* A plain link, never prefetched: opening it starts a new app's setup. */}
          <a href="/admin/seguridad?nueva=1">
            {factors.length ? "Agregar otra app" : "Configurar mi app"}
          </a>
        </Button>
        {factors.length > 0 && (
          <Button
            asChild
            size="lg"
            variant={two ? "primary" : "outline"}
            className="w-full"
          >
            <a href="/admin">Ir a Administración</a>
          </Button>
        )}
      </div>
      <SignOutButton />
    </AuthFrame>
  );
}

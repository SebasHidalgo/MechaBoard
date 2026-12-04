import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ENROL_COOKIE, openEnrolment, qrImage } from "@/server/auth/enrolment";
import { listedAdmin } from "@/server/modules/admin/access";
import { AuthFrame } from "../../AuthFrame";
import { Detour } from "../../Detour";
import { SignOutButton } from "../../SignOutButton";
import { CodeForm } from "../CodeForm";
import { date } from "../(panel)/parts";
import { EnrolButton } from "./EnrolButton";

export const metadata: Metadata = {
  title: "Su seguridad",
  robots: { index: false, follow: false },
};
export const instant = false;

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
  // Another app needs the code of one already set up first; Auth asks the same (the proxy sends here first).
  if (factors.length && user.aal !== "aal2")
    return <CodeForm mode="check" next="/admin/seguridad" />;
  // The app being set up, started by a post (startEnrolment): the same QR until its first code confirms it.
  const scanning = (await searchParams).paso === "escanear";
  const setup = scanning
    ? openEnrolment((await cookies()).get(ENROL_COOKIE)?.value, user.id)
    : null;
  if (setup)
    return (
      <CodeForm mode="enrol" qr={qrImage(setup.uri)} secret={setup.secret} />
    );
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
      {scanning && (
        <Notice tone="warning" className="mb-5">
          Esa configuración venció. Empiece de nuevo.
        </Notice>
      )}
      {!two && (
        <Notice className="mb-5">
          {factors.length
            ? "Agregue una segunda app de respaldo, por ejemplo en su gestor de contraseñas. Si pierde el celular, entra con ella."
            : "Después, agregue una segunda de respaldo, por ejemplo en su gestor de contraseñas: si pierde el celular, entra con ella."}
        </Notice>
      )}
      <div className="grid gap-3">
        <EnrolButton
          label={factors.length ? "Agregar otra app" : "Configurar mi app"}
          variant={two ? "outline" : "primary"}
        />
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

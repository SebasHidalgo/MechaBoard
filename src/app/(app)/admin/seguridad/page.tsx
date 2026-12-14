import type { Metadata } from "next";
import { ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { carriedAnswer } from "@/server/actions/carry";
import { ENROL_COOKIE, openEnrolment, qrImage } from "@/server/auth/enrolment";
import { listedAdmin } from "@/server/modules/admin/access";
import { profileOf } from "@/server/modules/people/profile";
import { AuthFrame } from "../../AuthFrame";
import { Detour } from "../../Detour";
import { SignOutButton } from "../../SignOutButton";
import { AdminFrame } from "../AdminFrame";
import { CodeForm } from "../CodeForm";
import { ListHead, date } from "../(panel)/parts";
import { EnrolButton } from "./EnrolButton";
import { FactorRow } from "./FactorRow";
import { NotFoundPage } from "@/components/page-answers";

export const metadata: Metadata = {
  title: "Seguridad",
  robots: { index: false, follow: false },
};
export const instant = false;

// Administración's second factor (amendment 2): the apps, a new one by its QR, and removing one while another stays.
export default async function Page({
  searchParams,
}: PageProps<"/admin/seguridad">) {
  await connection();
  const found = await listedAdmin("/admin/seguridad");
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
  const { user, factors } = found;
  const params = await searchParams;
  const answer = await carriedAnswer(params);
  // A code: never kept for a reload, and leaving asks nothing.
  const code = (form: React.ReactNode) => (
    <KeptForm owner={user.id} answer={answer} keep={false} ask={false}>
      {form}
    </KeptForm>
  );
  // Another app needs the code of one already set up first; Auth asks the same (the proxy sends here first).
  if (factors.length && user.aal !== "aal2")
    return code(<CodeForm mode="check" next="/admin/seguridad" />);
  // The app being set up, started by a post (startEnrolment): the same QR until its first code confirms it.
  const scanning = params.paso === "escanear";
  const setup = scanning
    ? openEnrolment((await cookies()).get(ENROL_COOKIE)?.value, user.id)
    : null;

  // The first app: the way in, as sign-in looks, before Administración opens.
  if (!factors.length)
    return setup ? (
      code(
        <CodeForm mode="enrol" qr={qrImage(setup.uri)} secret={setup.secret} />,
      )
    ) : (
      <AuthFrame
        scene={{ step: "entrar" }}
        title="Configure su segundo factor"
        lead={
          <p>
            Administración pide, además del correo, un código de 6 dígitos de
            una app autenticadora en su celular. Se configura una vez.
          </p>
        }
      >
        {scanning && <Expired />}
        <Notice className="mb-5">
          Después, agregue una segunda de respaldo, por ejemplo en su gestor de
          contraseñas: si pierde el celular, entra con ella.
        </Notice>
        <EnrolButton
          label="Configurar mi app"
          variant="primary"
          answer={answer}
        />
        <SignOutButton />
      </AuthFrame>
    );

  const me = await profileOf(user.id);
  const person = { name: me?.name ?? user.email ?? "", email: user.email };
  if (setup)
    return (
      <AdminFrame person={person}>
        {code(
          <CodeForm
            mode="enrol"
            qr={qrImage(setup.uri)}
            secret={setup.secret}
            framed
          />,
        )}
      </AdminFrame>
    );
  const two = factors.length >= 2;
  return (
    <AdminFrame person={person}>
      <div className="grid gap-8 md:gap-10">
        <PageHeader
          title="Su seguridad"
          lead="Para entrar a Administración, además del correo, se pide un código de una de estas apps."
          aside={
            <span className="flex items-center gap-2 rounded-pill border-2 border-border-strong bg-surface-raised px-3 py-1.5 text-app-label font-bold">
              <ShieldCheck
                aria-hidden="true"
                weight="fill"
                className="size-5"
              />
              Segundo factor activo
            </span>
          }
        />
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <section aria-labelledby="apps-title" className="grid min-w-0 gap-3">
            <ListHead
              id="apps-title"
              title="Sus apps autenticadoras"
              count={factors.length}
            />
            <ul
              aria-labelledby="apps-title"
              className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised"
            >
              {factors.map((f) => (
                <FactorRow
                  key={f.id}
                  factorId={f.id}
                  name={f.name || "App autenticadora"}
                  since={date(f.createdAt)}
                  left={factors.length - 1}
                />
              ))}
            </ul>
            {!two && (
              <p className="text-app-label text-ink-muted">
                Con una sola app no se puede quitar: Administración siempre pide
                un código.
              </p>
            )}
          </section>
          <aside
            aria-labelledby="add-title"
            className="grid gap-4 rounded-panel border-2 border-border-strong bg-surface-paper p-5"
          >
            <h2
              id="add-title"
              className="font-display text-app-title font-extrabold"
            >
              Otra app
            </h2>
            {scanning && <Expired />}
            {two ? (
              <p className="text-app-label text-ink-muted">
                Para cambiar de celular, agregue la app nueva y después quite la
                vieja.
              </p>
            ) : (
              <Notice>
                Agregue una segunda app de respaldo, por ejemplo en su gestor de
                contraseñas. Si pierde el celular, entra con ella.
              </Notice>
            )}
            <EnrolButton
              label="Agregar otra app"
              variant={two ? "outline" : "primary"}
              answer={answer}
            />
            <Button
              asChild
              size="lg"
              variant={two ? "primary" : "outline"}
              className="w-full"
            >
              <a href="/admin">Ir a Administración</a>
            </Button>
          </aside>
        </div>
      </div>
    </AdminFrame>
  );
}

function Expired() {
  return (
    <Notice tone="warning" className="mb-5">
      Esa configuración venció. Empiece de nuevo.
    </Notice>
  );
}

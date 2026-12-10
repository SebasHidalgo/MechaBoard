import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { brand } from "@/lib/brand";
import { maskEmail } from "@/lib/email-mask";
import { SIGN_OUT } from "@/shared/paths";
import { roleLabel } from "@/shared/roles";
import { newFormToken } from "@/server/actions/once";
import { nextParam } from "@/server/auth/rules";
import { currentUser } from "@/server/auth/session";
import { adminListed } from "@/server/modules/admin/access";
import { profileOf } from "@/server/modules/people/profile";
import {
  pendingInvitation,
  wasRemoved,
} from "@/server/modules/registration/invitation";
import { membershipsOf } from "@/server/modules/shops/create";
import { AuthFrame } from "../AuthFrame";
import { Detour } from "../Detour";
import { SignOutButton } from "../SignOutButton";
import { JoinShop } from "./JoinShop";
import { KeptForm } from "@/components/kept-form";
import { carriedAnswer } from "@/server/actions/carry";

export const metadata: Metadata = {
  title: "Sin taller",
  robots: { index: false, follow: false },
};
export const instant = false;

// A signed-in person without a shop: an invitation for their verified address first, else how to get one (R8, R9).
export default async function Page({ searchParams }: PageProps<"/sin-taller">) {
  await connection();
  const query = await searchParams;
  // Where the person was going (/auth/destino keeps it): the shop they open or join takes them there.
  const next = nextParam(query.next);
  const user = await currentUser();
  if (!user)
    redirect(`/entrar?next=${encodeURIComponent(next ?? "/sin-taller")}`);
  // None of the reads waits for the others.
  const [pending, shops, me, removed, admin] = await Promise.all([
    pendingInvitation(user.id),
    membershipsOf(user.id),
    profileOf(user.id),
    wasRemoved(user.id),
    adminListed(user.id),
  ]);
  // The proxy sends a marked admin away first; this is the server's own answer (docs/tenancy.md).
  if (admin)
    return (
      <Detour
        title="Su cuenta es de Administración"
        lead={`Esta cuenta entra solo a Administración, nunca a un taller de ${brand.name}.`}
        href="/admin"
        cta="Ir a Administración"
      />
    );
  if (shops.length)
    return (
      <Detour
        title="Usted ya tiene un taller"
        lead="Esta cuenta ya es parte de un taller."
        href="/app"
        cta={`Entrar a ${shops.length === 1 ? shops[0].shopName : "su taller"}`}
      />
    );

  if (pending?.kind === "shop")
    return (
      <AuthFrame
        scene={{
          step: "crear",
          name: pending.shopName,
          where: "Su taller, por abrir",
          still: true,
        }}
        title={`Tiene una invitación para abrir ${pending.shopName}`}
        lead={
          <p>
            {brand.controller.firstName} le invitó a abrir su taller en{" "}
            {brand.name}.{" "}
            {me
              ? "Siga para poner los datos del taller."
              : "Siga para poner sus datos y los del taller."}
          </p>
        }
      >
        <Button asChild size="lg" className="w-full">
          <Link
            href={
              next ? `/registro?next=${encodeURIComponent(next)}` : "/registro"
            }
          >
            Continuar
          </Link>
        </Button>
        <SignOutButton />
      </AuthFrame>
    );

  if (pending?.kind === "team") {
    const role = roleLabel(pending.role, me?.roleForm);
    return (
      <AuthFrame
        scene={{
          step: "crear",
          name: pending.shopName,
          where: `Le invitan como ${role}`,
          still: true,
        }}
        title={`Le invitaron a ${pending.shopName}`}
        lead={
          <p>
            Con el rol de <b className="text-ink">{role}</b>
            {me ? (
              <>
                . En el taller aparecerá como{" "}
                <b className="text-ink">{me.name}</b>.
              </>
            ) : (
              ". Antes, díganos cómo se llama."
            )}
          </p>
        }
      >
        <KeptForm owner={user.id} answer={await carriedAnswer(query)}>
          <JoinShop
            formToken={newFormToken()}
            invitation={pending.id}
            next={next}
            askName={!me}
            options={
              pending.role === "reception"
                ? null
                : [
                    roleLabel(pending.role, "masculine"),
                    roleLabel(pending.role, "feminine"),
                  ]
            }
          />
        </KeptForm>
        <SignOutButton />
      </AuthFrame>
    );
  }

  const account = user.email ? maskEmail(user.email) : null;
  return (
    <AuthFrame
      scene={{ step: "aviso" }}
      title={
        removed
          ? "Ya no forma parte de ese taller"
          : `${brand.name} funciona por invitación`
      }
    >
      {removed ? (
        <Notice tone="warning" className="mb-6">
          Para volver, pida que le inviten de nuevo.
        </Notice>
      ) : (
        <Notice className="mb-6">
          Esta cuenta{account && <> ({account})</>} todavía no es parte de un
          taller.
        </Notice>
      )}
      <section className="grid gap-1.5">
        <h2 className="font-display text-app-title font-extrabold">
          ¿Le invitaron a un taller?
        </h2>
        <p className="text-ink-muted">
          Abra el enlace que le mandaron por correo o por WhatsApp. Si la
          invitación era para otro correo, entre con ese.
        </p>
      </section>
      <section className="mt-5 grid gap-1.5">
        <h2 className="font-display text-app-title font-extrabold">
          ¿Quiere {brand.name} para su taller?
        </h2>
        <p className="text-ink-muted">
          Por ahora lo abrimos junto con talleres piloto. Déjenos sus datos y le
          escribimos por WhatsApp.
        </p>
      </section>
      <Button asChild size="lg" className="mt-6 w-full">
        <Link href="/#demo">Quiero ser taller piloto</Link>
      </Button>
      <form action={SIGN_OUT} method="post" className="mt-3">
        <Button type="submit" variant="ghost" size="sm" className="w-full">
          Entrar con otro correo
        </Button>
      </form>
    </AuthFrame>
  );
}

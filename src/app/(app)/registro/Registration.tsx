import Link from "next/link";
import { KeptForm } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { Email } from "@/components/ui/email";
import { AnswerToast } from "@/components/ui/toast";
import { Notice } from "@/components/ui/notice";
import { brand, waLink } from "@/lib/brand";
import { maskEmail } from "@/lib/email-mask";
import { SIGN_OUT } from "@/shared/paths";
import type { ActionResult } from "@/shared/result";
import { roleLabel } from "@/shared/roles";
import { newFormToken } from "@/server/actions/once";
import { currentUser } from "@/server/auth/session";
import { profileOf } from "@/server/modules/people/profile";
import {
  type OfferProblem,
  shopOffer,
} from "@/server/modules/registration/invitation";
import { membershipsOf } from "@/server/modules/shops/create";
import { AuthFrame } from "../AuthFrame";
import { GoogleSignIn } from "../GoogleSignIn";
import { SignOutButton } from "../SignOutButton";
import { CodeOffer } from "./CodeOffer";
import { OpenShop } from "./OpenShop";
import { Steps } from "./Steps";
import { TheirDetails } from "./TheirDetails";

// A shop invitation's page (R4–R7): what it shows follows the session, the invitation and the profile, so a person picks up where they left off.

const operator = brand.controller.firstName;

const UNUSABLE: Record<
  OfferProblem,
  { title: string; say: (shop: string | null) => string; ask: boolean }
> = {
  expired: {
    title: "Esta invitación venció",
    say: () =>
      `Las invitaciones para abrir un taller sirven 14 días. Escríbale a ${operator} y le manda una nueva.`,
    ask: true,
  },
  used: {
    title: "Esta invitación ya se usó",
    say: (shop) =>
      `Con ella ya se abrió ${shop ?? "un taller"}. Si fue usted, entre a su taller con el mismo correo.`,
    ask: false,
  },
  revoked: {
    title: "Esta invitación ya no sirve",
    say: () => `${operator} la anuló. Si cree que es un error, escríbale.`,
    ask: true,
  },
  replaced: {
    title: "Este enlace ya no sirve",
    say: () =>
      `${operator} le mandó la invitación otra vez, con un enlace nuevo. Use el del correo más reciente.`,
    ask: true,
  },
  not_found: {
    title: "No encontramos esta invitación",
    say: () =>
      `Revise que el enlace esté completo, tal como llegó en el correo. Si sigue sin abrir, escríbale a ${operator}.`,
    ask: true,
  },
};

function Unusable({
  problem,
  shopName,
  signedIn,
}: {
  problem: OfferProblem;
  shopName: string | null;
  signedIn: boolean;
}) {
  const u = UNUSABLE[problem];
  return (
    <AuthFrame scene={{ step: "aviso" }} title={u.title}>
      <Notice tone="warning" className="mb-5">
        {u.say(shopName)}
      </Notice>
      {u.ask ? (
        <Button asChild size="lg" className="w-full">
          <a href={waLink} rel="noopener noreferrer" target="_blank">
            Escribirle por WhatsApp
          </a>
        </Button>
      ) : (
        <Button asChild size="lg" className="w-full">
          {/* A plain link: it may leave for the shop's pages (docs/tenancy.md). */}
          <a href={signedIn ? "/app" : "/entrar"}>Entrar a {brand.name}</a>
        </Button>
      )}
    </AuthFrame>
  );
}

export async function Registration({
  token,
  next,
  otherGoogle = false,
  answer,
}: {
  token: string | null;
  // Where the person was going before the invitation: the new shop opens there.
  next: string | null;
  // Back from Google with an account not the invitation's (/auth/callback).
  otherGoogle?: boolean;
  // A step's refusal posted before the page's scripts (src/server/actions/carry.ts).
  answer: ActionResult<never> | null;
}) {
  const path =
    (token ? `/registro/${encodeURIComponent(token)}` : "/registro") +
    (next ? `?next=${encodeURIComponent(next)}` : "");
  const user = await currentUser();
  if (!user) {
    const offer = await shopOffer(null, token);
    if (!offer.ok)
      return (
        <Unusable
          problem={offer.problem}
          shopName={offer.shopName}
          signedIn={false}
        />
      );
    const masked = maskEmail(offer.email);
    const another = offer.kind === "existing_account";
    return (
      <AuthFrame
        scene={{
          step: "crear",
          name: offer.shopName,
          where: "Su taller, por abrir",
          still: true,
        }}
        title={
          another
            ? `Abra otro taller en ${brand.name}`
            : `Abra su taller en ${brand.name}`
        }
        lead={
          <>
            <p>
              {operator} le invitó a abrir{" "}
              <b className="text-ink">{offer.shopName}</b>
              {another ? ", otro taller aparte de lo que ya tiene" : ""}.
              Primero entre {another ? "con su cuenta, " : ""}con el correo de
              la invitación:{" "}
              <b className="text-ink">
                <Email address={masked} />
              </b>
              .
            </p>
            <Steps
              labels={
                another
                  ? ["Entrar", "Su taller"]
                  : ["Entrar", "Sus datos", "Su taller"]
              }
              current={0}
            />
          </>
        }
      >
        {otherGoogle && (
          <AnswerToast
            variant="warning"
            text={`La invitación es para otro correo: ${masked}. Entre con la cuenta de Google de ese correo o pida el código.`}
            id="registro"
            from={["error"]}
          />
        )}
        <CodeOffer
          formToken={newFormToken()}
          token={token!}
          next={next}
          answer={answer}
        />
        <GoogleSignIn next={path} />
        <p className="mt-4 text-app-label text-ink-muted">
          Con Google, use la cuenta de <Email address={masked} />. ¿Prefiere
          otro correo? Pídale a {operator} que le mande la invitación a ese.
        </p>
      </AuthFrame>
    );
  }

  // Neither read waits for the others.
  const [offer, me, shops] = await Promise.all([
    shopOffer(user.id, token),
    profileOf(user.id),
    membershipsOf(user.id),
  ]);
  if (!offer.ok)
    return token ? (
      <Unusable problem={offer.problem} shopName={offer.shopName} signedIn />
    ) : (
      <NoInvitation />
    );

  // R6: another account; signing out keeps this link, and the invitation stays as it is (amendment 8).
  if (!offer.mine) {
    const theirs = maskEmail(offer.email);
    return (
      <AuthFrame
        scene={{ step: "aviso" }}
        title="Esta invitación es para otro correo"
      >
        <Notice tone="warning" className="mb-5">
          Usted entró con {user.email ? maskEmail(user.email) : "otra cuenta"},
          y la invitación para abrir {offer.shopName} es para {theirs}. Solo
          sirve con ese correo.
        </Notice>
        <div className="grid gap-3">
          <form action={SIGN_OUT} method="post" className="min-w-0">
            <input type="hidden" name="next" value={path} />
            <Button
              type="submit"
              size="lg"
              className="w-full min-w-0 py-2 text-balance whitespace-normal"
            >
              <span className="min-w-0">
                Entrar con <Email address={theirs} />
              </span>
            </Button>
          </form>
          <p className="text-app-label text-ink-muted">
            Esto cierra la sesión. Al entrar con <Email address={theirs} />,
            usted vuelve a esta invitación.
          </p>
          <Button asChild variant="ghost" size="sm">
            <a href={shops.length ? "/app" : "/sin-taller"}>
              Seguir con esta cuenta
            </a>
          </Button>
        </div>
      </AuthFrame>
    );
  }

  if (!me)
    return (
      <KeptForm key="datos" owner={user.id} name="datos" answer={answer}>
        <TheirDetails
          formToken={newFormToken()}
          token={token}
          next={next}
          suggested={offer.personName ?? ""}
          email={user.email ?? ""}
        />
      </KeptForm>
    );

  // R10: one more shop, apart from the ones the person already has; an existing account's invitation skips «Sus datos» too.
  const current = shops.length === 1 ? shops[0].shopName : null;
  const twoSteps = shops.length > 0 || offer.kind === "existing_account";
  return (
    <KeptForm key="taller" owner={user.id} name="taller" answer={answer}>
      <OpenShop
        formToken={newFormToken()}
        token={token}
        next={next}
        shopName={offer.shopName}
        title={shops.length ? "Su otro taller" : `Su taller en ${brand.name}`}
        lead={
          shops.length ? (
            <p>
              {operator} le invitó a abrir un taller más. Queda aparte de{" "}
              {current ?? "sus otros talleres"}, con su propio equipo y su
              propia suscripción.
            </p>
          ) : (
            <p>
              Tres datos y listo. El taller queda a su nombre, con el rol{" "}
              {roleLabel("owner", me.roleForm)}.
            </p>
          )
        }
        steps={
          twoSteps
            ? ["Entrar", "Su taller"]
            : ["Entrar", "Sus datos", "Su taller"]
        }
        footer={
          shops.length ? (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="mt-3 w-full min-w-0"
            >
              {/* A plain link: it enters the shop's pages (docs/tenancy.md). */}
              <a href="/app">
                <span className="min-w-0 truncate">
                  {current ? `Volver a ${current}` : "Volver a sus talleres"}
                </span>
              </a>
            </Button>
          ) : (
            <SignOutButton />
          )
        }
      />
    </KeptForm>
  );
}

// Without a link and without an open invitation: the page for people without a shop says what else there is.
function NoInvitation() {
  return (
    <AuthFrame scene={{ step: "aviso" }} title="No tiene invitaciones">
      <Notice className="mb-5">
        Esta cuenta no tiene una invitación abierta para abrir un taller.
      </Notice>
      <Button asChild size="lg" className="w-full">
        <Link href="/sin-taller">Seguir</Link>
      </Button>
    </AuthFrame>
  );
}

import { LockKey, Phone, WhatsappLogo } from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { hourKept } from "@/lib/acceptance";
import { phoneShown, whatsappLink } from "@/lib/customer-display";
import { crTime, timeShown } from "@/lib/time-of-day";
import type { Gate as GateState } from "@/server/modules/receptions/link-access";
import { confirmLinkCodeAction, sendLinkCodeAction } from "./actions";
import { PageForm } from "./PageForm";
import { ShopFooter, ShopHeader } from "./parts";
import { SubmitButton } from "./SubmitButton";

// The page before the code (docs/f2.md, R10, F2-J4): the shop, why, and the address masked; nothing of the reception, before or after the scripts.

/** The answers the gate's forms leave in the address, each a code; never what was typed. */
export const CODE_ANSWERS = [
  "enviado",
  "espera",
  "sin-correo",
  "no-salio",
  "mal",
  "agotado",
  "vencido",
  "formato",
  "salio",
  "error",
] as const;
type CodeSaid = (typeof CODE_ANSWERS)[number];

const at = (d: Date) => hourKept(timeShown(crTime(d)));
const minutesLeft = (until: Date, now: Date) =>
  Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));

// A problem with the code typed, said at its field.
const FIELD: Partial<Record<CodeSaid, string>> = {
  mal: "Ese código no es el correcto. Revise el último correo e intente de nuevo.",
  formato: "Escriba los 6 números del código.",
};

export function Gate({
  g,
  token,
  said,
  ended,
}: {
  g: GateState;
  token: string;
  said: CodeSaid | null;
  // «Acepto» after the session ended (F2-J4): said here, a new code asked.
  ended: boolean;
}) {
  const now = new Date();
  const live = g.codeUntil !== null && g.codeUntil > now;
  const canSend = g.nextCodeAt === null || g.nextCodeAt <= now;
  const fieldProblem = live && said ? (FIELD[said] ?? null) : null;
  const phone = phoneShown(g.shopPhone);
  const failed = (
    <Notice tone="danger" title="No se pudo completar">
      Intente de nuevo. Si sigue sin poder, llame al taller al{" "}
      <span className="numeric whitespace-nowrap">{phone}</span>.
    </Notice>
  );
  const send = (label: string, variant: "primary" | "outline") =>
    canSend ? (
      <PageForm action={sendLinkCodeAction} failed={failed} className="grid">
        <input type="hidden" name="token" value={token} />
        <SubmitButton variant={variant}>{label}</SubmitButton>
      </PageForm>
    ) : (
      g.nextCodeAt && (
        <p className="numeric text-app-label text-ink-muted">
          Puede pedir otro código a las {at(g.nextCodeAt)}
        </p>
      )
    );
  const notYours = (
    <p className="text-app-label text-ink-muted">
      ¿Ese no es su correo? Llame a {g.shopName} al{" "}
      <a
        href={`tel:${g.shopPhone}`}
        className="numeric font-bold whitespace-nowrap text-ink underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
      >
        {phone}
      </a>
      .
    </p>
  );
  return (
    <div className="surface-app min-h-svh bg-surface">
      <ShopHeader name={g.shopName} phone={g.shopPhone} narrow />
      <main className="mx-auto grid max-w-xl gap-6 px-4 pt-6 pb-14 sm:px-8 sm:pt-10">
        {said === "salio" && (
          <Notice title="Salió de la recepción">
            Para verla de nuevo, pida otro código.
          </Notice>
        )}
        {ended && (
          <Notice tone="warning" title="Su sesión terminó">
            Por seguridad dura 30 minutos. Pida un código nuevo y vuelva a
            aceptar.
          </Notice>
        )}
        {said === "no-salio" && (
          <Notice tone="danger" title="No se pudo enviar el código">
            Intente de nuevo más tarde, o llame al taller al{" "}
            <span className="numeric whitespace-nowrap">{phone}</span>.
          </Notice>
        )}
        {said === "error" && failed}
        {!live && (said === "agotado" || said === "vencido") && (
          <Notice tone="warning" title="Ese código ya no sirve">
            {said === "agotado"
              ? "Se probó varias veces sin acertar. Pida otro código."
              : "Venció o ya se usó. Pida otro código."}
          </Notice>
        )}
        <section
          aria-labelledby="confirme"
          className="grid gap-5 rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-8"
        >
          <span
            aria-hidden="true"
            className="grid size-12 place-items-center rounded-pill border-2 border-border-strong bg-accent text-accent-ink"
          >
            <LockKey weight="bold" className="size-6" />
          </span>
          <div className="grid gap-2">
            <h1
              id="confirme"
              className="font-display text-app-hero font-extrabold text-balance"
            >
              Confirme que es usted
            </h1>
            <p className="text-pretty text-ink-muted">
              {g.email === null
                ? "Para proteger su información, esta recepción solo se muestra con un código que le enviamos a su correo."
                : "Para proteger su información, antes de mostrarle esta recepción le enviamos un código a su correo."}
            </p>
          </div>
          {g.email === null ? (
            <>
              <Notice tone="warning" title="El taller necesita su correo">
                Para enviarle el código, {g.shopName} necesita su correo. Llame
                al taller para dárselo.
              </Notice>
              <div className="grid gap-2 sm:flex">
                <Button asChild size="lg">
                  <a href={`tel:${g.shopPhone}`}>
                    <Phone aria-hidden="true" weight="bold" />
                    {/* One flex item: the button's gap would double the space. */}
                    <span>
                      Llamar al <span className="numeric">{phone}</span>
                    </span>
                  </a>
                </Button>
                {g.shopWhatsapp && (
                  <Button asChild variant="outline" size="lg">
                    <a
                      href={whatsappLink(g.shopPhone)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <WhatsappLogo aria-hidden="true" weight="bold" />
                      Escribir al taller
                    </a>
                  </Button>
                )}
              </div>
            </>
          ) : live ? (
            <>
              <p>
                Le enviamos un código a{" "}
                <strong className="font-bold wrap-anywhere">{g.email}</strong>.
              </p>
              <PageForm
                action={confirmLinkCodeAction}
                failed={failed}
                className="grid gap-4"
              >
                <input type="hidden" name="token" value={token} />
                <div className="grid gap-1.5">
                  <label htmlFor="codigo" className="text-app-label font-bold">
                    Código de 6 números
                  </label>
                  <Input
                    id="codigo"
                    name="code"
                    required
                    // Opened back from the mail app: straight to the field.
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={20}
                    spellCheck={false}
                    aria-invalid={fieldProblem ? true : undefined}
                    aria-describedby={
                      fieldProblem
                        ? "codigo-error codigo-vence"
                        : "codigo-vence"
                    }
                    className="max-w-60 font-display numeric text-app-figure tracking-[0.3em]"
                  />
                  <p
                    id="codigo-vence"
                    className="numeric text-app-label text-ink-muted"
                  >
                    {minutesLeft(g.codeUntil!, now) === 1
                      ? "Vence en 1 minuto"
                      : `Vence en ${minutesLeft(g.codeUntil!, now)} minutos`}
                  </p>
                  {fieldProblem && (
                    <FieldError id="codigo-error">{fieldProblem}</FieldError>
                  )}
                </div>
                <SubmitButton>Confirmar</SubmitButton>
              </PageForm>
              <div className="grid gap-3 border-t-2 border-border-subtle pt-4">
                {send("Enviar otro código", "outline")}
                {notYours}
              </div>
            </>
          ) : (
            <>
              <p>
                Se lo enviamos a{" "}
                <strong className="font-bold wrap-anywhere">{g.email}</strong>.
              </p>
              {send("Enviarme el código", "primary")}
              {notYours}
            </>
          )}
        </section>
        <ShopFooter shopName={g.shopName} />
      </main>
    </div>
  );
}

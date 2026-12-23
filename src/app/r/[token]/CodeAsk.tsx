import { useId } from "react";
import { Notice } from "@/components/ui/notice";
import { WaitButton } from "@/components/ui/wait-button";
import { waitShown } from "@/lib/acceptance";
import { phoneShown } from "@/lib/customer-display";
import type { Gate } from "@/server/modules/receptions/link-access";
import { confirmLinkCodeAction, sendLinkCodeAction } from "./actions";
import { CodeBoxes } from "./CodeBoxes";
import { RememberBox } from "./KeptInput";
import { PageForm } from "./PageForm";
import { SubmitButton } from "./SubmitButton";

// Asking for the link's code and confirming it (docs/f2.md, R10): before the page (F2-J4), and at the acceptance when the last one is older than 30 minutes (F2-J5).

/** The answers the code's forms leave in the address, each a code; never what was typed. */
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
export type CodeSaid = (typeof CODE_ANSWERS)[number];

// A problem with the code typed, said at its field.
const FIELD: Partial<Record<CodeSaid, string>> = {
  mal: "Ese código no es el correcto. Revise el último correo e intente de nuevo.",
  formato: "Escriba los 6 números del código.",
};

const isLive = (g: Gate, now: Date) =>
  g.codeUntil !== null && g.codeUntil > now;

const Failed = ({ phone }: { phone: string }) => (
  <Notice tone="danger" title="No se pudo completar">
    Intente de nuevo. Si sigue sin poder, llame al taller al{" "}
    <span className="numeric whitespace-nowrap">{phoneShown(phone)}</span>.
  </Notice>
);

/** What went wrong with a send or a code that no longer works, above the step. */
export function CodeNotices({ g, said }: { g: Gate; said: CodeSaid | null }) {
  if (said === "error") return <Failed phone={g.shopPhone} />;
  if (said === "no-salio")
    return (
      <Notice tone="danger" title="No se pudo enviar el código">
        Intente de nuevo más tarde, o llame al taller al{" "}
        <span className="numeric whitespace-nowrap">
          {phoneShown(g.shopPhone)}
        </span>
        .
      </Notice>
    );
  if ((said === "agotado" || said === "vencido") && !isLive(g, new Date()))
    return (
      <Notice tone="warning" title="Ese código ya no sirve">
        {said === "agotado"
          ? "Se probó varias veces sin acertar. Pida otro código."
          : "Venció o ya se usó. Pida otro código."}
      </Notice>
    );
  return null;
}

/** The step itself: «Enviarme el código», then the boxes, with the wait until another. */
export function CodeAsk({
  g,
  token,
  said,
  remember,
  from,
}: {
  g: Gate;
  token: string;
  said: CodeSaid | null;
  // The box's state, off unless a wrong code came with it on; null where the device is remembered already.
  remember: boolean | null;
  // Asked at the acceptance: each answer goes back there, and the field waits for a tap until one came.
  from?: "acepto";
}) {
  const id = useId();
  const now = new Date();
  const live = isLive(g, now);
  const error = said ? FIELD[said] : undefined;
  const phone = phoneShown(g.shopPhone);
  const minutes = live
    ? Math.max(1, Math.ceil((g.codeUntil!.getTime() - now.getTime()) / 60_000))
    : 0;
  const wait = g.nextCodeAt
    ? Math.max(0, Math.ceil((g.nextCodeAt.getTime() - now.getTime()) / 1000))
    : 0;
  const failed = <Failed phone={g.shopPhone} />;
  const place = (
    <>
      <input type="hidden" name="token" value={token} />
      {from && <input type="hidden" name="from" value={from} />}
    </>
  );
  const send = (label: string, variant: "primary" | "outline") => (
    <PageForm action={sendLinkCodeAction} failed={failed} className="grid">
      {place}
      <WaitButton
        key={now.getTime()}
        wait={wait}
        when={
          wait > 0
            ? `Puede pedir otro código ${waitShown(g.nextCodeAt!, now)}`
            : undefined
        }
        label={label}
        busy="Enviando…"
        variant={variant}
        size="lg"
        className="w-full sm:w-auto sm:justify-self-start"
      />
    </PageForm>
  );
  const notYours = (
    <p className="text-app-label wrap-anywhere text-ink-muted">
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
  const address = (
    <strong className="font-bold wrap-anywhere">{g.email}</strong>
  );
  if (!live)
    return (
      <>
        <p>Se lo enviamos a {address}.</p>
        {send("Enviarme el código", "primary")}
        {notYours}
      </>
    );
  return (
    <>
      <p id={`${id}-lead`}>
        Le enviamos un código a {address}.{" "}
        <span className="numeric">
          Vence en {minutes} {minutes === 1 ? "minuto" : "minutos"}.
        </span>
      </p>
      <PageForm
        action={confirmLinkCodeAction}
        failed={failed}
        className="grid gap-4"
      >
        {place}
        {/* Above the boxes: the sixth digit sends the form. */}
        {remember !== null && (
          <label className="flex cursor-pointer items-start gap-3 rounded-control border-2 border-border-subtle bg-surface-paper px-3.5 py-3 has-checked:border-border-strong">
            <RememberBox
              name="remember"
              checked={remember}
              aria-labelledby={`${id}-remember`}
              aria-describedby={`${id}-remember-hint`}
              className="size-6 shrink-0 cursor-pointer accent-ink"
            />
            <span className="grid gap-0.5">
              <span id={`${id}-remember`} className="font-bold">
                Recordar este dispositivo por 7 días
              </span>
              <span
                id={`${id}-remember-hint`}
                className="text-app-label text-ink-muted"
              >
                Solo en un celular o computadora que usa solo usted.
              </span>
            </span>
          </label>
        )}
        {/* A wrong code's answer lands here (actions.ts). */}
        <div id="codigo" className="scroll-mt-28">
          <CodeBoxes
            key={now.getTime()}
            lead={`${id}-lead`}
            hint={
              from
                ? "Al completar el sexto dígito, se confirma de una vez."
                : "Al completar el sexto dígito, se abre la recepción."
            }
            error={error}
            focus={!from || said !== null}
          />
        </div>
        <SubmitButton>Confirmar</SubmitButton>
      </PageForm>
      <div className="grid gap-3 border-t-2 border-border-subtle pt-4">
        {send("Enviar otro código", "outline")}
        {notYours}
      </div>
    </>
  );
}

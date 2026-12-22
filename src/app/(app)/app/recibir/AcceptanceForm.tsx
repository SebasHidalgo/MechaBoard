"use client";

import { ArrowLeft, Check } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { OptionCheckbox, OptionTiles } from "@/components/ui/option-tiles";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import {
  ACCEPTED_BY_MAX,
  REVIEW_AGAIN,
  type ReviewCause,
  reviewChange,
} from "@/lib/acceptance";
import { refusalToast } from "@/lib/answer";
import { LIMITS } from "@/lib/customers";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { useEmailTwin } from "../clientes/email-twin";
import { ActionBar } from "./ActionBar";
import { receiveReceptionAction } from "./actions";
import { sentTyped } from "./carried";

const SHOWN = ["via", "agreed", "acceptedBy", "email"];
// Each way's own part, shown by the choice, the same before the scripts.
const AT_COUNTER = "group-has-[[name=via][value=link]:checked]/form:hidden";
const BY_LINK = "hidden group-has-[[name=via][value=link]:checked]/form:grid";
const RADIO_RING =
  "has-[input[type=radio]:focus-visible]:outline-3 has-[input[type=radio]:focus-visible]:outline-offset-2 has-[input[type=radio]:focus-visible]:outline-focus";

// Step 8 «Revisión y aceptación» (docs/f2.md, R8, R14; F2-H, F2-J3): what was recorded, the acceptance at the counter or the customer's through the link, and «Recibir»; no date, set after the diagnosis.
export function AcceptanceForm({
  shopId,
  receptionId,
  reviewed,
  formToken,
  terms,
  names,
  email,
  backHref,
  waits,
  summary,
}: {
  shopId: string;
  receptionId: string;
  // What the customer reviews, as the box's value: a change to it asks to review it again (reviewedOf).
  reviewed: string;
  formToken: string;
  // The text the customer accepts, and its version.
  terms: { version: string; text: string };
  // Who may accept: the owner first, then whoever brought it.
  names: string[];
  // The customer's email, where the link's code goes; none, and «por enlace» asks for it here (F2-J4).
  email: string | null;
  backHref: string;
  // The notice's id while a required step lacks its answer: «Recibir» waits, and says why (R8, F2-H3).
  waits?: string;
  // What was recorded, the server's.
  summary: React.ReactNode;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(receiveReceptionAction),
    kept.answer,
  );
  const { errors, onChange, onPaste } = useFieldErrors(state, {});
  const live = useHydrated();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const sent = state?.ok === false ? state.values : undefined;
  const [accepted, setAccepted] = useState(sent?.acceptedBy ?? names[0] ?? "");
  // Ticked for what the page showed before: something changed since, so the customer has not reviewed this; which, said.
  const [stale, setStale] = useState<ReviewCause | null>(null);
  const shown = useRef(reviewed);
  useLayoutEffect(() => {
    const cause = reviewChange(shown.current, reviewed);
    if (!cause) return;
    shown.current = reviewed;
    if (box.current?.checked) {
      box.current.checked = false;
      setStale(cause);
    }
  }, [reviewed]);
  const refused = refusalToast(state, SHOWN);
  const emailTwin = useEmailTwin(shopId);

  const said = (name: string) =>
    errors[name] && (
      <FieldError id={id(`${name}-error`)}>{errors[name]}</FieldError>
    );
  const invalid = (name: string, ...hints: (string | false)[]) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && id(`${name}-error`), ...hints.map((h) => h && id(h))]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const agreedProblem =
    errors.agreed ?? (stale ? REVIEW_AGAIN[stale] : undefined);
  const name = (value: string) => {
    const f = form.current?.elements.namedItem("acceptedBy");
    if (!(f instanceof HTMLInputElement)) return;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(f, value);
    f.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return (
    <form
      ref={form}
      action={submit}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
      onSubmit={() => sentTyped(receptionId)}
      className="group/form grid gap-7"
    >
      {refused ? (
        <AnswerToast {...refused} id="recibir" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="recibir" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="receptionId" value={receptionId} />
      <input type="hidden" name="formToken" value={formToken} />

      <section aria-labelledby={id("lo-anotado")} className="grid gap-3">
        <h3
          id={id("lo-anotado")}
          className="font-display text-app-heading font-extrabold"
        >
          Lo anotado
        </h3>
        {summary}
      </section>

      <fieldset
        disabled={pending}
        className="grid gap-4 rounded-control border-2 border-border-strong bg-surface-paper p-4 sm:p-5"
      >
        <legend className="px-1 font-display text-app-heading font-extrabold">
          Aceptación
        </legend>
        <div className="grid gap-1.5">
          <OptionTiles
            role="radiogroup"
            aria-label="Cómo acepta el cliente"
            aria-describedby={errors.via ? id("via-error") : undefined}
            className="grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-2"
          >
            {(
              [
                ["counter", "El cliente está aquí: acepta ahora"],
                ["link", "El cliente no está: aceptará por enlace"],
              ] as const
            ).map(([value, label]) => (
              <OptionCheckbox
                key={value}
                className={RADIO_RING}
                input={
                  <input
                    type="radio"
                    name="via"
                    value={value}
                    defaultChecked={(sent?.via || "counter") === value}
                    className="sr-only"
                  />
                }
                label={label}
              />
            ))}
          </OptionTiles>
          {said("via")}
        </div>
        <p className={`${BY_LINK} gap-1 break-words`}>
          Al tocar «Recibir», la recepción queda con su número y «Pendiente de
          aceptación». Envíele el enlace: ahí el cliente revisa lo anotado,
          escribe su nombre y toca «Acepto».
        </p>
        {email ? (
          <p className={BY_LINK}>
            {/* One grid item: the text and the address read as one line. */}
            <span>
              Para abrirlo, le llega un código a{" "}
              <strong className="font-bold wrap-anywhere">{email}</strong>.
            </span>
          </p>
        ) : (
          <div className={`${BY_LINK} gap-1.5`}>
            <label htmlFor={id("email")} className="text-app-label font-bold">
              Correo del cliente
            </label>
            <p id={id("email-hint")} className="text-app-label text-ink-muted">
              Ahí le llega el código para abrir el enlace. Queda guardado en el
              cliente.
            </p>
            <Input
              id={id("email")}
              name="email"
              // Text, not email: hidden at the counter, a half-typed address must not hold «Recibir».
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              defaultValue={sent?.email ?? ""}
              maxLength={LIMITS.email}
              placeholder="Ej.: nombre@correo.com"
              className="sm:max-w-md"
              onChange={(e) => emailTwin.typed(e.currentTarget.value)}
              {...invalid(
                "email",
                emailTwin.shown && "email-twin",
                "email-hint",
              )}
            />
            {said("email")}
            {emailTwin.said(id("email-twin"))}
          </div>
        )}
        <div className={`${AT_COUNTER} grid gap-1.5`}>
          <p id={id("terms")} className="break-words">
            {terms.text}
          </p>
          <p className="numeric text-app-meta text-ink-muted">
            Texto de aceptación, versión {terms.version}
          </p>
          {/* In another tab: what this form holds stays. */}
          <a
            href="/app/ajustes/aviso"
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-tap items-center justify-self-start font-semibold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
          >
            Ver el aviso de privacidad para el cliente
          </a>
        </div>
        <div className={`${AT_COUNTER} grid gap-1.5`}>
          <label className="group/agreed flex min-h-tap-lg cursor-pointer items-center gap-3 rounded-control border-2 border-border-strong bg-surface-raised px-4 py-2 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-aria-invalid:border-danger has-aria-invalid:bg-danger-soft">
            <input
              ref={box}
              type="checkbox"
              name="agreed"
              // What it was ticked for: a kept draft brings it back only for the same.
              value={reviewed}
              defaultChecked={sent?.agreed === reviewed}
              onChange={() => setStale(null)}
              aria-invalid={agreedProblem ? true : undefined}
              aria-describedby={[
                agreedProblem && id("agreed-error"),
                id("terms"),
              ]
                .filter(Boolean)
                .join(" ")}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className="grid size-6.5 shrink-0 place-items-center rounded-plate border-2 border-border-strong bg-surface-raised text-ink-inverse group-has-checked/agreed:bg-surface-inverse"
            >
              <Check
                weight="bold"
                className="size-4.5 opacity-0 group-has-checked/agreed:opacity-100"
              />
            </span>
            <span className="font-bold">
              El cliente revisó y está de acuerdo
            </span>
          </label>
          {agreedProblem && (
            <FieldError id={id("agreed-error")}>{agreedProblem}</FieldError>
          )}
        </div>
        <div className={`${AT_COUNTER} grid gap-1.5`}>
          <label
            htmlFor={id("acceptedBy")}
            className="text-app-label font-bold"
          >
            Nombre de quien acepta
          </label>
          <Input
            id={id("acceptedBy")}
            name="acceptedBy"
            autoComplete="off"
            autoCapitalize="words"
            defaultValue={accepted}
            maxLength={ACCEPTED_BY_MAX}
            onChange={(e) => setAccepted(e.currentTarget.value)}
            {...invalid("acceptedBy")}
          />
          {said("acceptedBy")}
          {names.length > 1 && (
            <fieldset
              disabled={!live}
              className="mt-1 grid gap-2 noscript:hidden"
            >
              <legend className={legendClass}>O toque quién es</legend>
              <div className="flex flex-wrap gap-2">
                {names.map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={accepted.trim() === n}
                    onClick={() => name(n)}
                    className="inline-flex min-h-tap max-w-full cursor-pointer items-center gap-1.5 rounded-pill border-2 border-border-field bg-surface-raised px-4 font-bold break-words transition-colors duration-(--duration-fast) ease-standard select-none hover:border-border-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus aria-pressed:border-border-strong aria-pressed:bg-surface-inverse aria-pressed:text-ink-inverse"
                  >
                    {n}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      </fieldset>

      <ActionBar>
        <Link
          href={backHref}
          className={buttonVariants({
            variant: "outline",
            size: "lg",
            className: "px-5",
          })}
        >
          <ArrowLeft aria-hidden="true" weight="bold" />
          Atrás
        </Link>
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          // Off, not disabled: the keyboard still reaches it and hears why; before the scripts the server says it.
          aria-disabled={waits ? true : undefined}
          aria-describedby={waits}
          onClick={(e) => waits && e.preventDefault()}
          className="flex-1 aria-disabled:cursor-not-allowed aria-disabled:border-border-subtle aria-disabled:bg-surface-sunken aria-disabled:text-ink-muted aria-disabled:shadow-none aria-disabled:hover:bg-surface-sunken aria-disabled:active:bg-surface-sunken aria-disabled:active:shadow-none"
        >
          {!pending && <Check aria-hidden="true" weight="bold" />}
          {pending ? "Recibiendo…" : "Recibir"}
        </Button>
      </ActionBar>
    </form>
  );
}

"use client";

import {
  ChatCircle,
  Check,
  Copy,
  Envelope,
  LinkSimple,
} from "@phosphor-icons/react/dist/ssr";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useKept } from "@/components/kept-form";
import { AnswerToast, ToastGone, toast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PressButton } from "@/components/ui/press-button";
import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { inviteAction } from "../actions";
import { FieldError } from "@/components/ui/field-error";
import { Select } from "@/components/ui/select";
import type { Option } from "./styles";

// Inviting by email or by a link shown once; the form posts the action itself.
export function InvitePanel({
  formToken,
  options,
  shopName,
  shopId,
}: {
  formToken: string;
  options: Option[];
  shopName: string;
  shopId: string;
}) {
  const { answer: carried, saved } = useKept();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const [state, submit, pending] = useActionState(
    staleSafe(inviteAction),
    carried,
  );
  const { errors, onChange, onPaste } = useFieldErrors(state);
  useEffect(() => {
    if (state && (state.ok || state.changed)) saved();
  }, [state, saved]);
  const answer = state?.ok ? state.data : undefined;
  const [copied, setCopied] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"email" | "link">("email");
  // The form resets after its action; keyed, the select remounts with the last role sent; empty at first.
  const kept = (state?.ok ? state.data.role : state?.values?.role) ?? "";
  const [picked, setPicked] = useState(kept);
  const owner = picked === "owner";
  // Shown once: Equipo left behind is only hidden, so its link goes when the page does (docs/design-system.md, "Messages").
  const [left, setLeft] = useState<string>();
  useEffect(() => () => setLeft(answer?.link), [answer?.link]);
  const link = answer?.link === left ? undefined : answer?.link;
  const issued = options.find((o) => o.value === answer?.role)?.label ?? "";
  const message = `Le invito a ${shopName} en ${brand.name} con el rol ${issued}. Entre con este enlace (vence en 7 días): ${link}`;
  const refused = refusalToast(state, ["email", "role"]);
  const emailError = errors.email;
  const done = answer?.link
    ? "Enlace de invitación creado."
    : answer?.sent
      ? `Invitación enviada a ${answer.sent}.`
      : null;
  const modes = [
    { value: "email", label: "Por correo", Icon: Envelope },
    { value: "link", label: "Por enlace", Icon: LinkSimple },
  ] as const;
  return (
    <div className="grid gap-3">
      {done && (
        <AnswerToast variant="success" text={done} id="invitar" stamp={state} />
      )}
      {refused ? (
        <AnswerToast {...refused} id="invitar" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="invitar" stamp={state} />
      )}
      {/* Real radios: the arrow keys move between them, and the whole box is the target. */}
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="sr-only">Cómo invitar</legend>
        {modes.map((m) => (
          <label
            key={m.value}
            className="relative flex min-h-tap cursor-pointer items-center justify-center gap-2 rounded-control border-2 border-border-strong bg-surface-raised px-3 font-bold transition-colors duration-(--duration-fast) ease-standard has-checked:bg-accent has-checked:text-accent-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name="invite-mode"
              value={m.value}
              checked={mode === m.value}
              onChange={() => setMode(m.value)}
              className="absolute inset-0 cursor-pointer appearance-none opacity-0"
            />
            <m.Icon aria-hidden="true" weight="bold" className="size-5" />
            {m.label}
          </label>
        ))}
      </fieldset>
      <form
        action={submit}
        className="grid gap-3"
        onSubmit={() => setCopied(false)}
        onInput={onChange}
        onPaste={onPaste}
        onChange={onChange}
      >
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="shopId" value={shopId} />
        <input type="hidden" name="mode" value={mode} />
        {mode === "email" && (
          <label className="grid w-full gap-1.5 text-app-label font-semibold">
            Correo de la persona
            <input
              type="email"
              name="email"
              // React empties the form after its action; a refusal puts the address back.
              defaultValue={
                state?.ok === false ? state.values?.email : undefined
              }
              required
              maxLength={254}
              autoComplete="off"
              inputMode="email"
              disabled={pending}
              placeholder="Ej.: nombre@correo.com"
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? id("email-error") : undefined}
              className={cn(fieldClass, "min-h-13 font-normal")}
            />
            {emailError && (
              <span
                id={id("email-error")}
                className="font-semibold text-danger"
              >
                {emailError}
              </span>
            )}
          </label>
        )}
        <div className="grid gap-1.5">
          <label
            id={id("role-label")}
            htmlFor={id("role")}
            className="text-app-label font-semibold"
          >
            Rol de la persona invitada
          </label>
          <Select
            key={kept}
            id={id("role")}
            name="role"
            labelId={id("role-label")}
            placeholder="Elija el rol"
            options={options}
            defaultValue={kept}
            onValue={(v) => setPicked(v)}
            disabled={pending}
            required
            invalid={!!errors.role}
            describedBy={
              [errors.role && id("role-error"), owner && id("owner-warning")]
                .filter(Boolean)
                .join(" ") || undefined
            }
          />
          {errors.role && (
            <FieldError id={id("role-error")}>{errors.role}</FieldError>
          )}
        </div>
        {/* Under the role, before the button. */}
        {owner && (
          <Notice
            id={id("owner-warning")}
            tone="warning"
            className="text-app-label"
          >
            Con el rol Dueño se puede hacer todo lo que usted hace, incluso
            traspasar el taller.
          </Notice>
        )}
        <PressButton
          type="submit"
          pending={pending}
          size="lg"
          className="w-full"
        >
          {mode === "email" ? (
            <Envelope aria-hidden="true" weight="bold" />
          ) : (
            <LinkSimple aria-hidden="true" weight="bold" />
          )}
          {mode === "email"
            ? pending
              ? "Enviando…"
              : "Enviar invitación"
            : pending
              ? "Creando…"
              : "Crear enlace"}
        </PressButton>
      </form>
      {link && mode === "link" && (
        <div
          role="status"
          className="grid gap-3 rounded-control border-2 border-border-strong bg-accent p-3"
        >
          <p className="text-app-label font-semibold">
            Enlace listo para {issued}. Se muestra una sola vez, sirve para una
            persona y vence en 7 días.
          </p>
          <input
            ref={linkField}
            readOnly
            aria-label="Enlace de invitación"
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(fieldClass, "min-h-tap text-app-label")}
          />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            <Button asChild variant="ink">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ChatCircle aria-hidden="true" weight="bold" />
                Enviar por WhatsApp
              </a>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                // Plain-http pages (the local e2e) have no clipboard API: the selection fallback.
                const ok = await navigator.clipboard?.writeText(link).then(
                  () => true,
                  () => false,
                );
                if (!ok) {
                  linkField.current?.select();
                  if (!document.execCommand("copy")) {
                    toast.error(
                      "No pudimos copiar. Seleccione el enlace y cópielo.",
                    );
                    return;
                  }
                }
                setCopied(true);
                toast.success("Enlace copiado.");
              }}
            >
              {copied ? (
                <Check aria-hidden="true" weight="bold" />
              ) : (
                <Copy aria-hidden="true" weight="bold" />
              )}
              {copied ? "Enlace copiado" : "Copiar enlace"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

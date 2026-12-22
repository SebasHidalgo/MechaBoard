"use client";

import { useActionState, useId } from "react";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { Email } from "@/components/ui/email";
import { legendClass } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { reviewInvitation } from "../../actions";

export type Draft = {
  kind: "new_person" | "existing_account";
  personName: string | null;
  shopName: string;
  email: string;
  pilotRequestId: string | null;
};

const inputClass = "h-14";

// What the invitation says; with `owners` («Invitarle a otro taller» in Talleres), only the new shop's name.
export function InviteForm({
  initial,
  owners,
  page,
}: {
  initial: Draft;
  owners?: string[];
  // This variant's address, where a refusal posted before the scripts comes back.
  page: string;
}) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const [state, action, pending] = useActionState(
    staleSafe(reviewInvitation),
    useKept().answer,
  );
  const failed = state?.ok === false ? state : null;
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const refused = refusalToast(state, ["personName", "shopName", "email"]);
  const value = (name: keyof Draft) =>
    String(failed?.values?.[name] ?? initial[name] ?? "");
  const errorOf = (name: string) =>
    errors[name] && (
      <p
        id={id(`${name}-error`)}
        className="text-app-label font-semibold text-danger"
      >
        {errors[name]}
      </p>
    );
  const invalid = (name: string, hint?: string) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && id(`${name}-error`), hint && id(hint)]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const shopField = (
    <div className="grid gap-1.5">
      <Label htmlFor={id("shopName")}>
        {owners ? "Nombre del taller nuevo" : "Nombre del taller"}
      </Label>
      <Input
        id={id("shopName")}
        name="shopName"
        autoComplete="off"
        defaultValue={value("shopName")}
        disabled={pending}
        required
        minLength={2}
        maxLength={120}
        className={inputClass}
        {...invalid("shopName")}
      />
      {errorOf("shopName")}
    </div>
  );
  return (
    <form
      action={action}
      onInput={onChange}
      onPaste={onPaste}
      onChange={onChange}
      noValidate
      className="grid gap-5"
    >
      <input type="hidden" name="page" value={page} />
      {refused ? (
        <AnswerToast {...refused} id="invitar" stamp={state} />
      ) : (
        failed && <ToastGone id="invitar" stamp={state} />
      )}
      <input
        type="hidden"
        name="pilotRequestId"
        value={initial.pilotRequestId ?? ""}
      />
      {owners ? (
        <>
          {owners.length === 1 ? (
            <div>
              <p className="text-app-label text-ink-muted">Para</p>
              <p className="font-bold">
                <Email address={owners[0]} />
              </p>
              <input type="hidden" name="email" value={owners[0]} />
            </div>
          ) : (
            <fieldset className="grid gap-2" {...invalid("email")}>
              <legend className={legendClass}>¿A cuál dueño?</legend>
              {owners.map((o, n) => (
                <label
                  key={o}
                  className="flex min-h-tap cursor-pointer items-center gap-3 rounded-control border-2 border-border-subtle px-3 has-checked:border-border-strong"
                >
                  <input
                    type="radio"
                    name="email"
                    value={o}
                    defaultChecked={
                      failed?.values?.email
                        ? failed.values.email === o
                        : n === 0
                    }
                    disabled={pending}
                    className="size-5 accent-accent"
                  />
                  <span className="min-w-0">
                    <Email address={o} />
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {errorOf("email")}
          {shopField}
          <p className="text-app-label text-ink-muted">
            Ya tiene cuenta: no se le piden sus datos. La invitación sirve 14
            días y una sola vez.
          </p>
        </>
      ) : (
        <>
          {initial.kind === "existing_account" && (
            <Notice>
              Ese correo ya tiene cuenta: la invitación es para abrir otro
              taller, sin pedir el nombre.
            </Notice>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor={id("personName")}>Nombre de la persona</Label>
            <Input
              id={id("personName")}
              name="personName"
              autoComplete="off"
              defaultValue={value("personName")}
              disabled={pending}
              maxLength={120}
              className={inputClass}
              {...invalid("personName", "personName-hint")}
            />
            {errorOf("personName")}
            <p
              id={id("personName-hint")}
              className="text-app-label text-ink-muted"
            >
              Si el correo ya tiene cuenta, no hace falta: la invitación será
              para otro taller.
            </p>
          </div>
          {shopField}
          <div className="grid gap-1.5">
            <Label htmlFor={id("email")}>Correo</Label>
            <Input
              id={id("email")}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Ej.: nombre@correo.com"
              defaultValue={value("email")}
              disabled={pending}
              required
              maxLength={254}
              className={inputClass}
              {...invalid("email", "email-hint")}
            />
            {errorOf("email")}
            <p id={id("email-hint")} className="text-app-label text-ink-muted">
              Solo con este correo se puede abrir el taller. La invitación sirve
              14 días y una sola vez.
            </p>
          </div>
        </>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        Revisar y mandar
      </Button>
    </form>
  );
}

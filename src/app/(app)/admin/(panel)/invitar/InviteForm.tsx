"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { reviewInvitation } from "../../actions";

export type Draft = {
  personName: string;
  shopName: string;
  email: string;
  pilotRequestId: string | null;
};

const FIELDS = [
  {
    name: "personName",
    label: "Nombre de la persona",
    autoComplete: "off",
  },
  { name: "shopName", label: "Nombre del taller", autoComplete: "off" },
] as const;

// What the invitation says; the next page shows the address large before anything is sent.
export function InviteForm({ initial }: { initial: Draft }) {
  const [state, action, pending] = useActionState(
    staleSafe(reviewInvitation),
    null,
  );
  const failed = state?.ok === false ? state : null;
  const errors = failed?.fieldErrors ?? {};
  const refused = refusalToast(state, ["personName", "shopName", "email"]);
  const value = (name: keyof Draft) =>
    String(failed?.values?.[name] ?? initial[name] ?? "");
  const errorOf = (name: string) =>
    errors[name] && (
      <p
        id={`${name}-error`}
        className="text-app-label font-semibold text-danger"
      >
        {errors[name]}
      </p>
    );
  return (
    <form
      action={action}
      noValidate
      className="grid gap-5 rounded-panel border-3 border-border-strong bg-surface-raised p-5 sm:p-6"
    >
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
      {FIELDS.map((f) => (
        <div key={f.name} className="grid gap-1.5">
          <Label htmlFor={f.name}>{f.label}</Label>
          <Input
            id={f.name}
            name={f.name}
            autoComplete={f.autoComplete}
            defaultValue={value(f.name)}
            disabled={pending}
            required
            minLength={2}
            maxLength={120}
            className="h-14"
            aria-invalid={errors[f.name] ? true : undefined}
            aria-describedby={errors[f.name] ? `${f.name}-error` : undefined}
          />
          {errorOf(f.name)}
        </div>
      ))}
      <div className="grid gap-1.5">
        <Label htmlFor="email">Correo</Label>
        <Input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="nombre@gmail.com"
          defaultValue={value("email")}
          disabled={pending}
          required
          maxLength={254}
          className="h-14"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={
            errors.email ? "email-error email-hint" : "email-hint"
          }
        />
        {errorOf("email")}
        <p id="email-hint" className="text-app-label text-ink-muted">
          Solo con este correo se puede abrir el taller. La invitación sirve 14
          días y una sola vez.
        </p>
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        Revisar y mandar
      </Button>
    </form>
  );
}

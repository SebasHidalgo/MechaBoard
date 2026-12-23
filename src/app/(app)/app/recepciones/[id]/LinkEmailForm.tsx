"use client";

import { useActionState, useId } from "react";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { AnswerToast, toast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { LIMITS } from "@/lib/customers";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useEmailTwin } from "../../clientes/email-twin";
import { addLinkEmailAction } from "../actions";

// «Enlace del cliente» for a customer without an email (F2-J4): the link's code goes there, so it is asked here and saved to the customer.
export function LinkEmailForm({
  shopId,
  receptionId,
  customerId,
}: {
  shopId: string;
  receptionId: string;
  // Null for a role that never sees this form.
  customerId: string | null;
}) {
  const kept = useKept();
  // Saved, the page draws the link's buttons in its place: the toast outlives the form.
  const [state, submit, pending] = useActionState(
    staleSafe(async (...args: Parameters<typeof addLinkEmailAction>) => {
      const answer = await addLinkEmailAction(...args);
      if (answer.ok) {
        kept.saved();
        toast.success("Correo guardado. Ya puede crear el enlace.");
      }
      return answer;
    }),
    kept.answer,
  );
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const id = useId();
  const emailTwin = useEmailTwin(shopId, customerId ?? undefined);
  const sent = state?.ok === false ? state.values : undefined;
  const refused = refusalToast(state, ["email"]);
  return (
    <form
      action={submit}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
      className="grid gap-3"
    >
      {refused ? (
        <AnswerToast {...refused} id="correo-enlace" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="correo-enlace" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="receptionId" value={receptionId} />
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-app-label font-bold">
          Correo del cliente
        </label>
        <p id={`${id}-hint`} className="text-app-label text-ink-muted">
          Queda guardado en el cliente, como al editarlo.
        </p>
        <Input
          id={id}
          name="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={LIMITS.email}
          defaultValue={sent?.email ?? ""}
          placeholder="Ej.: nombre@correo.com"
          onInput={(e) => emailTwin.typed(e.currentTarget.value)}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={[
            errors.email && `${id}-error`,
            emailTwin.shown && `${id}-twin`,
            `${id}-hint`,
          ]
            .filter(Boolean)
            .join(" ")}
        />
        {errors.email && (
          <FieldError id={`${id}-error`}>{errors.email}</FieldError>
        )}
        {emailTwin.said(`${id}-twin`)}
      </div>
      <Button
        type="submit"
        size="lg"
        disabled={pending}
        aria-busy={pending || undefined}
        className="w-full sm:w-auto sm:justify-self-start"
      >
        {pending ? "Guardando…" : "Guardar correo"}
      </Button>
    </form>
  );
}

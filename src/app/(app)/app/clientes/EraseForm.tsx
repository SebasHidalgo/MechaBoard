"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { NO_NAME, NOT_THE_NAME } from "@/lib/customer-form";
import { sameName } from "@/lib/customers";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { eraseCustomerAction } from "./actions";

/** Erasing a customer (R16, F2-K): their name written to confirm, then its dialog; before the scripts, this page is the confirmation. */
export function EraseForm({
  shopId,
  customerId,
  name,
  stays,
  formToken,
  cancelHref,
}: {
  shopId: string;
  customerId: string;
  name: string;
  // What stays and until when, as the dialog says it again.
  stays: string;
  formToken: string;
  cancelHref: string;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(eraseCustomerAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(state);
  const form = useRef<HTMLFormElement>(null);
  const field = useId();
  const [asking, setAsking] = useState(false);
  const live = useHydrated();
  const sent = state?.ok === false ? state.values : undefined;
  const refused = refusalToast(state, ["name"]);
  return (
    <>
      <form
        ref={form}
        action={submit}
        onInput={onChange}
        onChange={onChange}
        onPaste={onPaste}
        onSubmit={(e) => {
          if (!live) return;
          e.preventDefault();
          const typed = String(new FormData(e.currentTarget).get("name") ?? "");
          if (!sameName(typed, name)) {
            setProblem("name", typed.trim() ? NOT_THE_NAME : NO_NAME);
            e.currentTarget
              .querySelector<HTMLInputElement>("[name=name]")
              ?.focus();
            return;
          }
          setAsking(true);
        }}
        className="grid min-w-0 grid-cols-1 gap-6"
      >
        {refused ? (
          <AnswerToast {...refused} id="borrar" stamp={state} />
        ) : (
          state?.ok === false && <ToastGone id="borrar" stamp={state} />
        )}
        <input type="hidden" name="shopId" value={shopId} />
        <input type="hidden" name="customerId" value={customerId} />
        <input type="hidden" name="shown" value={name} />
        <input type="hidden" name="formToken" value={formToken} />
        <div className="grid grid-cols-1 gap-1.5">
          <label htmlFor={field} className="text-app-label font-bold">
            Para confirmar, escriba el nombre del cliente
          </label>
          <p id={`${field}-hint`} className="text-app-body break-words">
            <strong>{name}</strong>
          </p>
          <Input
            id={field}
            name="name"
            autoComplete="off"
            autoCapitalize="words"
            spellCheck={false}
            required
            maxLength={200}
            defaultValue={sent?.name}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={
              errors.name ? `${field}-error ${field}-hint` : `${field}-hint`
            }
          />
          {errors.name && (
            <FieldError id={`${field}-error`}>{errors.name}</FieldError>
          )}
        </div>
        <div className="grid gap-3 border-t-2 border-border-subtle pt-6">
          <Button
            type="submit"
            variant="destructive"
            size="lg"
            disabled={pending}
            aria-busy={pending || undefined}
            className="w-full"
          >
            {pending ? "Borrando…" : "Borrar para siempre"}
          </Button>
          <Link
            href={cancelHref}
            data-leaves-form
            className={buttonVariants({
              variant: "ghost",
              size: "lg",
              className: "w-full",
            })}
          >
            Cancelar
          </Link>
        </div>
      </form>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        destructive
        eyebrow="No se puede deshacer"
        title={`¿Borrar los datos de ${name}?`}
        description={`Se borran de una vez su nombre, sus contactos, su identificación y sus notas. ${stays}`}
        confirmLabel="Sí, borrar"
        // On success the action lands on the customer's page; only a refusal comes back.
        onConfirm={() => eraseCustomerAction(new FormData(form.current!))}
      />
    </>
  );
}

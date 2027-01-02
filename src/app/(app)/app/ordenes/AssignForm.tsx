"use client";

import { useActionState, useId, useRef } from "react";
import { useKept } from "@/components/kept-form";
import { FieldError } from "@/components/ui/field-error";
import { OptionCheckbox } from "@/components/ui/option-tiles";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { NOBODY, ordersShown } from "@/lib/orders";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { assignOrderAction } from "./actions";
import { useDrawnOrder } from "./Drawn";
import { FormActions } from "./FormActions";
import { hearChanged, leftToSay } from "./said";

const FIELDS = ["mechanic"];
const anyone = (v: string): v is string => v !== "";
const RADIO_RING =
  "has-[input[type=radio]:focus-visible]:outline-3 has-[input[type=radio]:focus-visible]:outline-offset-2 has-[input[type=radio]:focus-visible]:outline-focus";

/** «Asignar» (docs/f3.md, R16): one of the shop's people, each with the open orders they have, or nobody. */
export function AssignForm({
  shopId,
  orderId,
  revision,
  mechanic,
  members,
  formToken,
  cancelHref,
}: {
  shopId: string;
  orderId: string;
  revision: number;
  // Who has it now, or NOBODY, with their name.
  mechanic: { id: string; name: string | null };
  members: { id: string; name: string; roleLabel: string; open: number }[];
  formToken: string;
  cancelHref: string;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(assignOrderAction, hearChanged),
    kept.answer,
  );
  const { errors, onChange } = useFieldErrors(state);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const drawn = useDrawnOrder(
    { revision, is: mechanic.id },
    { form, answer: state, pending },
    {
      name: "mechanic",
      among: anyone,
      fields: FIELDS,
      title: "Alguien cambió quién la tiene",
      said: (now) =>
        now === NOBODY
          ? "Ahora no la tiene nadie."
          : `Ahora la tiene ${mechanic.name ?? "otra persona"}.`,
    },
  );
  const sent = state?.ok === false ? state.values : kept.typed;
  const refused = refusalToast(leftToSay(state), FIELDS);
  const choices = [
    ...members.map((m) => ({
      value: m.id,
      label: m.name,
      note: `${m.roleLabel}, ${m.open ? ordersShown(m.open) : "sin órdenes"}`,
    })),
    { value: NOBODY, label: "Sin asignar", note: "La orden queda sin nadie" },
  ];
  return (
    <form
      ref={form}
      noValidate
      action={submit}
      onInput={onChange}
      onChange={onChange}
      className="grid gap-6"
    >
      {refused ? (
        <AnswerToast {...refused} id="orden" stamp={state} />
      ) : (
        state?.ok === false &&
        !state.rowChanged && <ToastGone id="orden" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="orderId" value={orderId} />
      {drawn.hidden}
      <input type="hidden" name="from" value="asignar" />
      <input type="hidden" name="formToken" value={formToken} />
      <fieldset className="grid min-w-0 gap-3">
        <legend className="mb-3 font-display text-app-heading font-extrabold">
          ¿Quién la tiene a cargo?
        </legend>
        <div
          role="radiogroup"
          aria-label="Quién la tiene a cargo"
          aria-describedby={errors.mechanic ? `${id}-error` : undefined}
          className="grid auto-rows-fr gap-2 sm:grid-cols-2"
        >
          {choices.map(({ value, label, note }) => (
            <OptionCheckbox
              key={value}
              className={RADIO_RING}
              labelClassName="wrap-anywhere"
              input={
                <input
                  type="radio"
                  name="mechanic"
                  value={value}
                  required
                  defaultChecked={(sent?.mechanic ?? drawn.is) === value}
                  className="sr-only"
                />
              }
              label={
                <span className="grid gap-0.5">
                  <span>{label}</span>{" "}
                  <span className="numeric text-app-label font-semibold opacity-80">
                    {note}
                  </span>
                </span>
              }
            />
          ))}
        </div>
        {errors.mechanic && (
          <FieldError id={`${id}-error`}>{errors.mechanic}</FieldError>
        )}
      </fieldset>
      <FormActions
        label="Guardar"
        pendingLabel="Guardando…"
        pending={pending}
        cancelHref={cancelHref}
      />
      {drawn.notice}
    </form>
  );
}

"use client";

import { useActionState, useId, useRef } from "react";
import { useKept } from "@/components/kept-form";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { OptionCheckbox, OptionTiles } from "@/components/ui/option-tiles";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { DELIVERED_TO_MAX, ORDER_STATE_LABEL } from "@/lib/orders";
import { staleSafe } from "@/lib/stale-action";
import type { OrderState } from "@/lib/tokens";
import { useFieldErrors } from "@/lib/use-field-errors";
import { moveOrderAction } from "./actions";
import { useDrawnMove } from "./Drawn";
import { FormActions } from "./FormActions";
import { ReasonField } from "./ReasonField";
import { hearChanged, leftToSay } from "./said";

const SHOWN = ["who", "deliveredTo", "reason"];
const RADIO_RING =
  "has-[input[type=radio]:focus-visible]:outline-3 has-[input[type=radio]:focus-visible]:outline-offset-2 has-[input[type=radio]:focus-visible]:outline-focus";
// Another person's name, asked only once chosen, the same before the scripts.
const OTHER = "hidden group-has-[[name=who][value=otra]:checked]/form:grid";

/** «Entregar» (docs/f3.md, R7): who takes the vehicle, the customer's name one tap away; before it is ready, why too. */
export function DeliverForm({
  shopId,
  orderId,
  revision,
  state: now,
  customer,
  formToken,
  cancelHref,
}: {
  shopId: string;
  orderId: string;
  revision: number;
  state: OrderState;
  customer: string;
  formToken: string;
  cancelHref: string;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(moveOrderAction, hearChanged),
    kept.answer,
  );
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const drawn = useDrawnMove(
    { revision, state: now },
    { form, answer: state, pending },
  );
  const early = drawn.is !== "listo";
  const sent = state?.ok === false ? state.values : kept.typed;
  const refused = refusalToast(leftToSay(state), SHOWN);
  return (
    <form
      ref={form}
      noValidate
      action={submit}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
      className="group/form grid gap-6"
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
      <input type="hidden" name="to" value="entregado" />
      <input type="hidden" name="from" value="entregar" />
      <input type="hidden" name="customerName" value={customer} />
      <input type="hidden" name="formToken" value={formToken} />
      {early && (
        <Notice
          tone="warning"
          title={`La orden ${drawn.moved ? "estaba" : "está"} en «${ORDER_STATE_LABEL[drawn.is]}»`}
        >
          El vehículo se va sin que el trabajo esté listo: escriba por qué.
        </Notice>
      )}
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-display text-app-heading font-extrabold">
          ¿Quién se lo lleva?
        </legend>
        <OptionTiles
          role="radiogroup"
          aria-label="Quién se lleva el vehículo"
          aria-describedby={errors.who ? `${id}-who-error` : undefined}
          className="grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-2"
        >
          {(
            [
              ["cliente", customer],
              ["otra", "Otra persona"],
            ] as const
          ).map(([value, label]) => (
            <OptionCheckbox
              key={value}
              className={RADIO_RING}
              labelClassName="wrap-anywhere"
              input={
                <input
                  type="radio"
                  name="who"
                  value={value}
                  required
                  defaultChecked={sent?.who === value}
                  className="sr-only"
                />
              }
              label={label}
            />
          ))}
        </OptionTiles>
        {errors.who && (
          <FieldError id={`${id}-who-error`}>{errors.who}</FieldError>
        )}
        <div className={`${OTHER} gap-1.5`}>
          <label htmlFor={`${id}-name`} className="text-app-label font-bold">
            Nombre de quien se lo lleva
          </label>
          <Input
            id={`${id}-name`}
            name="deliveredTo"
            autoComplete="off"
            autoCapitalize="words"
            maxLength={DELIVERED_TO_MAX}
            defaultValue={sent?.deliveredTo}
            aria-invalid={errors.deliveredTo ? true : undefined}
            aria-describedby={
              errors.deliveredTo ? `${id}-name-error` : undefined
            }
          />
          {errors.deliveredTo && (
            <FieldError id={`${id}-name-error`}>
              {errors.deliveredTo}
            </FieldError>
          )}
        </div>
      </fieldset>
      {early && (
        <ReasonField
          id={`${id}-reason`}
          label="Por qué se va sin terminar"
          hint="Queda en el historial de la orden."
          placeholder="Ej.: Lo lleva a otro taller."
          value={sent?.reason}
          error={errors.reason}
        />
      )}
      <FormActions
        label="Entregar"
        pendingLabel="Entregando…"
        pending={pending}
        cancelHref={cancelHref}
      />
      {drawn.notice}
    </form>
  );
}

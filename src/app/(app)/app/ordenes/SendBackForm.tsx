"use client";

import { useActionState, useId, useRef } from "react";
import { useKept } from "@/components/kept-form";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { ORDER_STATE_LABEL } from "@/lib/orders";
import { staleSafe } from "@/lib/stale-action";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { useFieldErrors } from "@/lib/use-field-errors";
import { moveOrderAction } from "./actions";
import { useDrawnMove } from "./Drawn";
import { FormActions } from "./FormActions";
import { ReasonField } from "./ReasonField";
import { hearChanged, leftToSay } from "./said";

/** «Devolver un paso» (docs/f3.md, R4): one step back, with why. */
export function SendBackForm({
  shopId,
  orderId,
  revision,
  state: now,
  formToken,
  cancelHref,
}: {
  shopId: string;
  orderId: string;
  revision: number;
  state: OrderState;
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
  const to = ORDER_STATES[ORDER_STATES.indexOf(drawn.is) - 1];
  const sent = state?.ok === false ? state.values : kept.typed;
  const refused = refusalToast(leftToSay(state), ["reason"]);
  return (
    <form
      ref={form}
      noValidate
      action={submit}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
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
      <input type="hidden" name="to" value={to} />
      <input type="hidden" name="from" value="devolver" />
      <input type="hidden" name="formToken" value={formToken} />
      <ReasonField
        id={`${id}-reason`}
        label="Por qué vuelve"
        hint="Queda en el historial de la orden, con quién la devolvió y cuándo."
        placeholder="Ej.: El ruido sigue: hay que revisarlo otra vez."
        value={sent?.reason}
        error={errors.reason}
      />
      <FormActions
        label={`Devolver a «${ORDER_STATE_LABEL[to]}»`}
        pendingLabel="Devolviendo…"
        pending={pending}
        cancelHref={cancelHref}
      />
      {drawn.notice}
    </form>
  );
}

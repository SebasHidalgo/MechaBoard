"use client";

import { useActionState, useId } from "react";
import { useKept } from "@/components/kept-form";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { ORDER_STATE_LABEL } from "@/lib/orders";
import { staleSafe } from "@/lib/stale-action";
import type { OrderState } from "@/lib/tokens";
import { useFieldErrors } from "@/lib/use-field-errors";
import { moveOrderAction } from "./actions";
import { FormActions } from "./FormActions";
import { ReasonField } from "./ReasonField";
import { hearChanged, leftToSay } from "./said";

/** «Devolver un paso» (docs/f3.md, R4): one step back, with why. */
export function SendBackForm({
  shopId,
  orderId,
  revision,
  to,
  formToken,
  cancelHref,
}: {
  shopId: string;
  orderId: string;
  revision: number;
  to: OrderState;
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
  const sent = state?.ok === false ? state.values : undefined;
  const refused = refusalToast(leftToSay(state), ["reason"]);
  return (
    <form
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
      <input type="hidden" name="revision" value={revision} />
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
    </form>
  );
}

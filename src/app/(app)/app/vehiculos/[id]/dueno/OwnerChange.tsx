"use client";

import { useActionState, useId } from "react";
import { Button } from "@/components/ui/button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import type { ActionResult } from "@/shared/result";
import { changeOwnerAction } from "../../actions";
import { useOwnerFlow } from "../../OwnerFlow";
import { OwnerSlot } from "../../OwnerSlot";

// «Cambiar dueño» (F2-E, F2-F2; docs/f2.md, R7): the owner search's choice, then the change.
export function OwnerChange({
  shopId,
  vehicleId,
  formToken,
  volver,
  answer,
}: {
  shopId: string;
  vehicleId: string;
  formToken: string;
  // A reception's step 2 it came from, to go back to.
  volver: string | null;
  answer: ActionResult<never> | null;
}) {
  const flow = useOwnerFlow();
  // The form's own id: OwnerSlot's field, outside it, names it.
  const form = useId();
  const [state, submit, pending] = useActionState(
    staleSafe(changeOwnerAction),
    answer,
  );
  const { errors, clear } = useFieldErrors(state);
  const refused = refusalToast(state, ["ownerId"]);
  return (
    <div className="grid gap-6">
      <OwnerSlot
        form={form}
        field="ownerId"
        problem={errors.ownerId}
        onChosen={() => clear("ownerId")}
      />
      <form
        id={form}
        action={submit}
        className="border-t-2 border-border-subtle pt-6"
      >
        {refused ? (
          <AnswerToast {...refused} id="dueno" stamp={state} />
        ) : (
          state?.ok === false && <ToastGone id="dueno" stamp={state} />
        )}
        <input type="hidden" name="shopId" value={shopId} />
        <input type="hidden" name="vehicleId" value={vehicleId} />
        <input type="hidden" name="q" value={flow.query} />
        {volver && <input type="hidden" name="volver" value={volver} />}
        <input type="hidden" name="formToken" value={formToken} />
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="w-full sm:w-auto"
        >
          {pending ? "Cambiando…" : "Cambiar dueño"}
        </Button>
      </form>
    </div>
  );
}

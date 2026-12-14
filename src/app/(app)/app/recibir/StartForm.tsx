"use client";

import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";
import { startReceptionAction } from "./actions";

// «Sí, es este», at the thumb: the vehicle's reception starts, or the open one resumes; a plain form before the scripts.
export function StartForm({
  shopId,
  vehicleId,
  plate,
  formToken,
  answer,
}: {
  shopId: string;
  vehicleId: string;
  // The search it came from, so an answer before the scripts lands on it again.
  plate: string;
  formToken: string;
  answer: ActionResult<never> | null;
}) {
  const [state, submit, pending] = useActionState(
    staleSafe(startReceptionAction),
    answer,
  );
  const refused = refusalToast(state);
  return (
    <form action={submit} className="flex flex-1 lg:flex-none">
      {refused ? (
        <AnswerToast {...refused} id="recibir" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="recibir" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="vehicleId" value={vehicleId} />
      <input type="hidden" name="placa" value={plate} />
      <input type="hidden" name="formToken" value={formToken} />
      <Button
        type="submit"
        size="lg"
        disabled={pending}
        aria-busy={pending || undefined}
        className="flex-1"
      >
        {pending ? "Empezando…" : "Sí, es este"}
        {!pending && <ArrowRight aria-hidden="true" weight="bold" />}
      </Button>
    </form>
  );
}

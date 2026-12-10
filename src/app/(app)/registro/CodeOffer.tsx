"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";
import { registrationCode } from "./actions";

// One tap: the code goes to the invitation's address, which the person never types.
export function CodeOffer({
  formToken,
  token,
  next,
  answer,
}: {
  formToken: string;
  token: string;
  next: string | null;
  answer: ActionResult<never> | null;
}) {
  const [state, action, pending] = useActionState(
    staleSafe(registrationCode),
    answer,
  );
  const refused = refusalToast(state, []);
  return (
    <>
      {refused && <AnswerToast {...refused} id="registro" stamp={state} />}
      <form action={action}>
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="token" value={token} />
        {next && <input type="hidden" name="next" value={next} />}
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "Enviando…" : "Enviarme un código"}
        </Button>
      </form>
    </>
  );
}

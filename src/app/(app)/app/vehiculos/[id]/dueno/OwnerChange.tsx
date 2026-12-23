"use client";

import { useActionState, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConflictDialog } from "@/components/conflict-dialog";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PressButton } from "@/components/ui/press-button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { BASE } from "@/lib/form-changes";
import { otherOf } from "@/lib/step-values";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import type { ActionResult } from "@/shared/result";
import { changeOwnerAction } from "../../actions";
import { useOwnerFlow } from "../../OwnerFlow";
import { OwnerSlot } from "../../OwnerSlot";

const TITLE = "El dueño cambió mientras usted elegía";

// «Cambiar dueño» (F2-E, F2-F2; docs/f2.md, R7): the owner search's choice, then the change, from the owner the page showed (docs/forms.md, "Someone else's save").
export function OwnerChange({
  shopId,
  vehicleId,
  owner,
  formToken,
  volver,
  answer,
}: {
  shopId: string;
  vehicleId: string;
  // Whose it is now.
  owner: { id: string; name: string };
  formToken: string;
  // A reception's step 2 it came from, to go back to.
  volver: string | null;
  answer: ActionResult<never> | null;
}) {
  const flow = useOwnerFlow();
  // The form's own id: OwnerSlot's field, outside it, names it.
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [state, submit, pending] = useActionState(
    staleSafe(changeOwnerAction),
    answer,
  );
  const { errors, clear } = useFieldErrors(state);
  const [seen, setSeen] = useState(state);
  const [comparing, setComparing] = useState(false);
  const live = useHydrated();
  // Passed on since the choice was made (a live fetch, a reload); with no one chosen, or the very one it went to, there is nothing to compare.
  const { chosen, over } = flow;
  const moved =
    !!over && over !== owner.id && !!chosen && chosen.id !== owner.id;
  const stale = state?.ok === false && !!state.rowChanged;
  if (state !== seen) {
    setSeen(state);
    setComparing(stale);
  }
  // Refused before the scripts: the page came back with the owner as it is now, and the choice.
  const back =
    stale && state.carried && state.values?.[`${BASE}ownerId`] !== owner.id;
  const refused =
    back || (stale && moved) ? null : refusalToast(state, ["ownerId"]);
  return (
    <div className="grid gap-6">
      <div role="status" className="empty:hidden">
        {(moved || back) && (
          <Notice tone="warning" title={TITLE}>
            <span className="grid justify-items-start gap-3">
              <span>
                Ahora es de {owner.name}. No se cambió nada: lo que usted eligió
                sigue aquí.
              </span>
              {moved && live && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => setComparing(true)}
                >
                  Ver cambios
                </Button>
              )}
            </span>
          </Notice>
        )}
        {moved && (
          <ConflictDialog
            open={comparing}
            onOpenChange={setComparing}
            other={otherOf(null, "")}
            title={TITLE}
            rows={[{ label: "Dueño", theirs: owner.name, mine: chosen.name }]}
            opener={() => form.current?.querySelector("button")}
            onTheirs={() => {
              setComparing(false);
              flow.choose(null);
            }}
            onMine={() => {
              flushSync(() => {
                setComparing(false);
                flow.stand();
              });
              form.current?.requestSubmit();
            }}
          />
        )}
      </div>
      <OwnerSlot
        form={formId}
        field="ownerId"
        problem={errors.ownerId}
        onChosen={() => clear("ownerId")}
      />
      <form
        ref={form}
        id={formId}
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
        <input
          type="hidden"
          name={`${BASE}ownerId`}
          value={moved ? over : owner.id}
        />
        <input type="hidden" name="q" value={flow.query} />
        {volver && <input type="hidden" name="volver" value={volver} />}
        <input type="hidden" name="formToken" value={formToken} />
        <PressButton
          type="submit"
          size="lg"
          pending={pending}
          className="w-full sm:w-auto"
        >
          {pending ? "Cambiando…" : "Cambiar dueño"}
        </PressButton>
      </form>
    </div>
  );
}

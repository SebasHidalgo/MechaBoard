"use client";

import { useState, type RefObject } from "react";
import { ArrivingNotice } from "@/components/arriving-notice";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { BASE } from "@/lib/form-changes";
import { ORDER_STATE_LABEL } from "@/lib/orders";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { useHydrated } from "@/lib/use-hydrated";

type Now = { revision: number; state: OrderState };
const STATE = `${BASE}state`;

/** The order a move's form was drawn from, sent as it was: never another person's newer move under what is being written (docs/forms.md, "Someone else's save"). */
export function useDrawnOrder(
  now: Now,
  form: RefObject<HTMLFormElement | null>,
) {
  const kept = useKept();
  const live = useHydrated();
  const [drawn] = useState<Now>(() => {
    const carried = kept.answer;
    // A draft's, or a field's refusal's; an order that moved is drawn as it is now.
    const from =
      kept.from ??
      (carried?.ok === false && !carried.rowChanged
        ? carried.values
        : undefined);
    const state = ORDER_STATES.find((s) => s === from?.[STATE]);
    return from?.revision && state
      ? { revision: Number(from.revision), state }
      : now;
  });
  const go = () => {
    const typed = Object.fromEntries(
      [...new FormData(form.current!)].flatMap(([k, v]) =>
        typeof v === "string" && ["who", "deliveredTo", "reason"].includes(k)
          ? [[k, v]]
          : [],
      ),
    );
    kept.again(typed, typed);
  };
  return {
    state: drawn.state,
    hidden: (
      <>
        <input type="hidden" name="revision" value={drawn.revision} />
        <input type="hidden" name={STATE} value={drawn.state} />
      </>
    ),
    /** Said after the form, where nothing moves under a tap. */
    moved: (pending: boolean) => (
      <ArrivingNotice>
        {drawn.revision !== now.revision && !pending && (
          <Notice
            tone="warning"
            title="La orden cambió mientras usted escribía"
          >
            <span className="grid justify-items-start gap-3">
              <span>
                {`Ahora está en «${ORDER_STATE_LABEL[now.state]}». Lo que escribió aquí era para «${ORDER_STATE_LABEL[drawn.state]}».`}
              </span>
              {live && (
                <Button type="button" variant="outline" onClick={go}>
                  Seguir con la orden como está
                </Button>
              )}
            </span>
          </Notice>
        )}
      </ArrivingNotice>
    ),
  };
}

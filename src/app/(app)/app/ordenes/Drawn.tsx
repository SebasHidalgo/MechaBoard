"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrivingNotice } from "@/components/arriving-notice";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { toast } from "@/components/ui/toast";
import { BASE } from "@/lib/form-changes";
import { ORDER_STATE_LABEL } from "@/lib/orders";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { useHydrated } from "@/lib/use-hydrated";
import type { ActionResult } from "@/shared/result";

type Now = { revision: number; state: OrderState };
const STATE = `${BASE}state`;

/** The order a move's form was drawn from, sent as it was: never another person's newer move under what is being written (docs/forms.md, "Someone else's save"). */
export function useDrawnOrder(
  now: Now,
  form: RefObject<HTMLFormElement | null>,
  answer: ActionResult<unknown> | null,
  pending: boolean,
) {
  const kept = useKept();
  const live = useHydrated();
  const [[first, older]] = useState<[Now, boolean]>(() => {
    const carried = kept.answer;
    // A draft's, or a field's refusal's; an order that moved is drawn as it is now.
    const from =
      kept.from ??
      (carried?.ok === false && !carried.rowChanged
        ? carried.values
        : undefined);
    const state = ORDER_STATES.find((s) => s === from?.[STATE]);
    return from?.revision && state
      ? [{ revision: Number(from.revision), state }, true]
      : [now, false];
  });
  // Moved and moved back: the step is the one it was written for.
  const drawn = first.state === now.state ? now : first;
  // Said only over what someone wrote or sent: an untouched form is drawn again by itself (KeptForm).
  const refused = answer?.ok === false && !!answer.rowChanged;
  const moved = drawn !== now;
  const behind = moved && !pending && (older || kept.waiting || refused);
  // The browser says nothing of a field left empty (noValidate): the focus goes to the first one refused, once, and never from a field the person went on to.
  const sentFrom = useRef<Element | null>(null);
  const [carriedHere] = useState(answer);
  useEffect(() => {
    if (answer === carriedHere || answer?.ok !== false || !answer.fieldErrors)
      return;
    const at = document.activeElement;
    if (
      at !== sentFrom.current &&
      at !== document.body &&
      !at?.matches("[type=submit]")
    )
      return;
    const errors = answer.fieldErrors;
    const field = ["who", "deliveredTo", "reason"].find((f) => errors[f]);
    form.current
      ?.querySelector<HTMLElement>(`[name="${field}"]:not([type=hidden])`)
      ?.focus();
  }, [answer, carriedHere, form]);
  useEffect(() => {
    if (pending) sentFrom.current = document.activeElement;
  }, [pending]);
  const go = () => {
    const typed = Object.fromEntries(
      [...new FormData(form.current!)].flatMap(([k, v]) =>
        typeof v === "string" && ["who", "deliveredTo", "reason"].includes(k)
          ? [[k, v]]
          : [],
      ),
    );
    toast.dismiss("orden");
    kept.again(typed, typed);
  };
  return {
    state: drawn.state,
    moved,
    hidden: (
      <>
        <input type="hidden" name="revision" value={drawn.revision} />
        <input type="hidden" name={STATE} value={drawn.state} />
      </>
    ),
    /** Said after the form, where nothing moves under a tap. */
    notice: (
      <ArrivingNotice>
        {behind && (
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

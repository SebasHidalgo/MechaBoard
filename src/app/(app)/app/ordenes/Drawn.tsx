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

// What the form is about (the order's state, who has it) and the revision it was read with.
type Now<T extends string> = { revision: number; is: T };

type Sent = {
  form: RefObject<HTMLFormElement | null>;
  answer: ActionResult<unknown> | null;
  pending: boolean;
};

const ASKED = ["who", "deliveredTo", "reason"];
const isState = (v: string): v is OrderState =>
  ORDER_STATES.some((s) => s === v);
/** A move's: written for the state it leaves. */
export const useDrawnMove = (
  { revision, state }: { revision: number; state: OrderState },
  sent: Sent,
) =>
  useDrawnOrder({ revision, is: state }, sent, {
    name: "state",
    among: isState,
    fields: ASKED,
    title: "La orden cambió mientras usted escribía",
    said: (now, drawn) =>
      `Ahora está en «${ORDER_STATE_LABEL[now]}». Lo que escribió aquí era para «${ORDER_STATE_LABEL[drawn]}».`,
  });

/** The order a form was drawn from, sent as it was: never another person's newer move under what is being written (docs/forms.md, "Someone else's save"). */
export function useDrawnOrder<T extends string>(
  now: Now<T>,
  { form, answer, pending }: Sent,
  {
    name,
    among,
    fields,
    title,
    said,
  }: {
    // What it is called in the form, and what it may be.
    name: string;
    among: (v: string) => v is T;
    // What a person writes or chooses in it, in their order.
    fields: readonly string[];
    title: string;
    said: (now: T, drawn: T) => string;
  },
) {
  const kept = useKept();
  const IS = `${BASE}${name}`;
  const live = useHydrated();
  const [[first, older]] = useState<[Now<T>, boolean]>(() => {
    const carried = kept.answer;
    // A draft's, or a field's refusal's; an order that moved is drawn as it is now.
    const from =
      kept.from ??
      (carried?.ok === false && !carried.rowChanged
        ? carried.values
        : undefined);
    const is = from?.[IS];
    return from?.revision && is !== undefined && among(is)
      ? [{ revision: Number(from.revision), is }, true]
      : [now, false];
  });
  // Changed and changed back: it is what it was written for.
  const drawn = first.is === now.is ? now : first;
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
    const field = fields.find((f) => errors[f]);
    const its = `[name="${field}"]:not([type=hidden])`;
    const box = form.current;
    // A group's chosen one, as Tab would.
    (
      box?.querySelector<HTMLElement>(`${its}:checked`) ??
      box?.querySelector<HTMLElement>(its)
    )?.focus();
  }, [answer, carriedHere, form, fields]);
  useEffect(() => {
    if (pending) sentFrom.current = document.activeElement;
  }, [pending]);
  const go = () => {
    const typed = Object.fromEntries(
      [...new FormData(form.current!)].flatMap(([k, v]) =>
        typeof v === "string" && fields.includes(k) ? [[k, v]] : [],
      ),
    );
    toast.dismiss("orden");
    kept.again(typed, typed);
  };
  return {
    is: drawn.is,
    moved,
    hidden: (
      <>
        <input type="hidden" name="revision" value={drawn.revision} />
        <input type="hidden" name={IS} value={drawn.is} />
      </>
    ),
    /** Said after the form, where nothing moves under a tap. */
    notice: (
      <ArrivingNotice>
        {behind && (
          <Notice tone="warning" title={title}>
            <span className="grid justify-items-start gap-3">
              <span>{said(now.is, drawn.is)}</span>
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

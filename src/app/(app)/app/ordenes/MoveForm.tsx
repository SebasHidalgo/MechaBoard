"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { flashText } from "@/lib/flash";
import type { OrderState } from "@/lib/tokens";
import { useAction } from "@/lib/use-action";
import { useHydrated } from "@/lib/use-hydrated";
import { moveOrderAction } from "./actions";

/** A move that asks nothing (docs/f3.md): in place with the scripts, a plain form before them; `confirm`, its dialog first. */
export function MoveForm({
  shopId,
  orderId,
  revision,
  to,
  formToken,
  label,
  pendingLabel,
  variant = "primary",
  confirm,
}: {
  shopId: string;
  orderId: string;
  // As the page shows it: another person's move since is said, never written over.
  revision: number;
  to: OrderState;
  formToken: string;
  label: string;
  pendingLabel: string;
  variant?: "primary" | "outline";
  confirm?: { title: string; description: string; confirmLabel: string };
}) {
  const live = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  const [asking, setAsking] = useState(false);
  const send = () => {
    moved.current = true;
    return moveOrderAction(new FormData(form.current!));
  };
  const { run, pending } = useAction(send, { success: flashText });
  // This person's own step left no button here: the focus goes to what comes next, never to the top of the page.
  const moved = useRef(false);
  useLayoutEffect(
    () => () => {
      if (!moved.current) return;
      setTimeout(() =>
        document
          .querySelector<HTMLElement>("[data-order-next]")
          ?.focus({ preventScroll: true }),
      );
    },
    [],
  );
  return (
    <>
      <form
        ref={form}
        action={moveOrderAction}
        onSubmit={(e) => {
          if (!live) return;
          e.preventDefault();
          if (confirm) setAsking(true);
          else void run();
        }}
      >
        <input type="hidden" name="shopId" value={shopId} />
        <input type="hidden" name="orderId" value={orderId} />
        <input type="hidden" name="revision" value={revision} />
        <input type="hidden" name="to" value={to} />
        <input type="hidden" name="formToken" value={formToken} />
        <Button
          type="submit"
          size="lg"
          variant={variant}
          pending={pending}
          className="w-full sm:w-auto"
        >
          {pending ? pendingLabel : label}
        </Button>
      </form>
      {confirm && (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          {...confirm}
          onConfirm={send}
          success={flashText("orden-reabierta")}
        />
      )}
    </>
  );
}

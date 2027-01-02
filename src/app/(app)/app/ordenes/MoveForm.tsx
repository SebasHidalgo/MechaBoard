"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { flashText } from "@/lib/flash";
import type { OrderState } from "@/lib/tokens";
import { useAction } from "@/lib/use-action";
import { useHydrated } from "@/lib/use-hydrated";
import { assignOrderAction, moveOrderAction } from "./actions";

/** A move that asks nothing, or «Tomar esta orden» (docs/f3.md): in place with the scripts, a plain form before them; `confirm`, its dialog first. */
export function MoveForm({
  shopId,
  orderId,
  revision,
  formToken,
  label,
  pendingLabel,
  variant = "primary",
  confirm,
  ...sends
}: {
  shopId: string;
  orderId: string;
  // As the page shows it: another person's move since is said, never written over.
  revision: number;
  formToken: string;
  label: string;
  pendingLabel: string;
  variant?: "primary" | "outline";
  confirm?: { title: string; description: string; confirmLabel: string };
  // Where it goes, or who takes it.
} & ({ to: OrderState } | { mechanic: string })) {
  const live = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  const [asking, setAsking] = useState(false);
  const action = "to" in sends ? moveOrderAction : assignOrderAction;
  const send = () => action(new FormData(form.current!));
  const { run, pending } = useAction(send, { success: flashText });
  return (
    <>
      <form
        ref={form}
        action={action}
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
        {Object.entries(sends).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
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

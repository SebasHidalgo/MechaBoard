"use client";

import { PressButton } from "@/components/ui/press-button";
import { flashOf } from "@/lib/flash";
import { fields, useAction } from "@/lib/use-action";
import { useHydrated } from "@/lib/use-hydrated";
import { keepCustomerAction } from "./actions";

/** «Conservar» (R15, F2-K2): in place with the scripts, a plain form before them. */
export function KeepForm({
  shopId,
  customerId,
  name,
}: {
  shopId: string;
  customerId: string;
  name: string;
}) {
  const live = useHydrated();
  const { run, pending } = useAction(
    () => keepCustomerAction(fields({ shopId, customerId })),
    { success: flashOf("cliente-conservado")!.text },
  );
  return (
    <form
      action={keepCustomerAction}
      onSubmit={(e) => {
        if (!live) return;
        e.preventDefault();
        void run();
      }}
    >
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="customerId" value={customerId} />
      <PressButton
        type="submit"
        variant="outline"
        size="sm"
        pending={pending}
        aria-label={`Conservar los datos de ${name}`}
      >
        {pending ? "Un momento…" : "Conservar"}
      </PressButton>
    </form>
  );
}

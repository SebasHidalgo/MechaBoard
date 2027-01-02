"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { leavesOrders } from "@/lib/orders";
import { fields } from "@/lib/use-action";
import { leaveAction } from "../actions";

// Leaving the shop; the last owner is told why not instead.
export function LeaveShop({
  lastOwner,
  feminine,
  shopId,
  openOrders,
}: {
  lastOwner: boolean;
  // How the person writes their role: this is said to them.
  feminine: boolean;
  shopId: string;
  // Left without a mechanic if they go (docs/f3.md, R16).
  openOrders: number;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="md"
        onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
        className="w-full border-danger text-danger hover:bg-surface-raised sm:w-auto sm:justify-self-start"
      >
        Salir del taller
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="¿Salir de este taller?"
        description={`Deja de ver este taller en cuanto confirme. Para volver, alguien tendrá que invitarle de nuevo.${leavesOrders("Usted", openOrders)}`}
        confirmLabel="Sí, salir"
        destructive
        eyebrow="Usted sale del taller"
        blocked={
          lastOwner
            ? `Usted es ${feminine ? "la única dueña" : "el único dueño"} del taller y no puede salir: el taller quedaría sin nadie a cargo. Primero traspáselo a otra persona.`
            : undefined
        }
        // On success the action redirects; only a refusal comes back.
        onConfirm={() => leaveAction(fields({ shopId }))}
      />
    </>
  );
}

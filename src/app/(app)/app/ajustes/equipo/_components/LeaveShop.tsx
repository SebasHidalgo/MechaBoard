"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fields } from "@/lib/use-action";
import { leaveAction } from "../actions";

// Leaving the shop; the last owner is told why not instead.
export function LeaveShop({
  lastOwner,
  shopId,
}: {
  lastOwner: boolean;
  shopId: string;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="md"
        onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
        className="border-danger text-danger hover:bg-surface-raised"
      >
        Salir del taller
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="¿Salir de este taller?"
        description="Deja de ver este taller en cuanto confirme. Para volver, alguien tendrá que invitarle de nuevo."
        confirmLabel="Sí, salir"
        destructive
        blocked={
          lastOwner
            ? "Usted es el único dueño del taller y no puede salir: el taller quedaría sin dueño. Primero traspáselo a otra persona."
            : undefined
        }
        // On success the action redirects; only a refusal comes back.
        onConfirm={() => leaveAction(fields({ shopId }))}
      />
    </>
  );
}

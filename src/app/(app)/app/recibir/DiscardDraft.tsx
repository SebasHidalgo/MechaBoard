"use client";

import { Trash } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { discardDraftAction } from "./actions";
import { hearLate, sentTyped } from "./carried";

// «Descartar recepción»: through its confirmation, so it needs the scripts, its room kept until they run; untouched, a draft goes by itself after 7 days.
export function DiscardDraft({
  shopId,
  receptionId,
  revision,
  plate,
}: {
  shopId: string;
  receptionId: string;
  revision: number;
  plate: string;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const live = useHydrated();
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="lg"
        onClick={() => setOpen(true)}
        className={cn("px-0", !live && "invisible noscript:hidden")}
      >
        <Trash aria-hidden="true" weight="bold" />
        Descartar recepción
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        destructive
        eyebrow="Se borra lo anotado"
        title={
          <>
            ¿Descartar la recepción de{" "}
            <span className="plate-text">{plate}</span>?
          </>
        }
        description="Se borra lo que se anotó en sus pasos. El vehículo y su dueño quedan como están."
        confirmLabel="Descartar"
        onConfirm={async () => {
          const form = new FormData();
          form.set("shopId", shopId);
          form.set("receptionId", receptionId);
          form.set("revision", String(revision));
          sentTyped(receptionId);
          const answer = await discardDraftAction(form);
          hearLate(answer, null, form);
          return answer;
        }}
        success="Recepción descartada."
        onSuccess={() => router.push("/app/recibir")}
      />
    </>
  );
}

"use client";

import { DeviceMobile } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fields } from "@/lib/use-action";
import { removeFactor } from "../factor-actions";

// One authenticator app; «Quitar» only while `left` others stay, and the server refuses the last one too.
export function FactorRow({
  factorId,
  name,
  since,
  left,
}: {
  factorId: string;
  name: string;
  since: string;
  left: number;
}) {
  const removable = left > 0;
  const [asking, setAsking] = useState(false);
  return (
    <li className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5 sm:px-5">
      <span
        aria-hidden="true"
        className="grid size-11 place-items-center rounded-pill border-2 border-border-strong bg-surface-paper"
      >
        <DeviceMobile weight="bold" className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="font-bold break-words">{name}</p>
        <p className="text-app-label text-ink-muted">Desde el {since}</p>
      </div>
      {removable && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="px-3 text-danger"
          onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
        >
          Quitar
        </Button>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`¿Quitar la app «${name}»?`}
        description={`Sus códigos dejan de servir para entrar a Administración. ${left === 1 ? "Le queda la otra app." : `Le quedan ${left} apps.`}`}
        confirmLabel="Sí, quitarla"
        destructive
        eyebrow="Sus códigos dejan de servir"
        onConfirm={() => removeFactor(fields({ factorId }))}
        success="App quitada."
      />
    </li>
  );
}

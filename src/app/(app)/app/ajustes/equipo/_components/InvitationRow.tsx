"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fields } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { resendAction, revokeAction } from "../actions";
import { leaving } from "./styles";

// One pending invitation with its "Revocar", confirmed first.
export function InvitationRow({
  formToken,
  shopId,
  invitationId,
  roleLabel,
  detail,
  email,
  emailFailed = false,
  canRevoke,
}: {
  formToken: string;
  shopId: string;
  invitationId: string;
  roleLabel: string;
  detail: string;
  email: string | null;
  emailFailed?: boolean;
  canRevoke: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [resending, setResending] = useState(false);
  const [gone, setGone] = useState(false);
  return (
    <li
      data-leaving={gone || undefined}
      className={cn(
        "grid grid-rows-[1fr] rounded-control border-2 border-border-strong bg-surface-raised p-3",
        leaving,
        gone && "grid-rows-[0fr] border-transparent p-0 opacity-0",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 overflow-hidden">
        <div className="min-w-0">
          <p className="font-bold">
            {roleLabel}
            {email && (
              <span className="font-normal text-ink-muted"> · {email}</span>
            )}
          </p>
          {emailFailed && (
            <p className="text-app-label font-semibold text-danger">
              No se pudo enviar
            </p>
          )}
          <p className="text-app-label text-ink-muted">{detail}</p>
        </div>
        {canRevoke && (
          <div className="flex flex-wrap gap-2">
            {email && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={(e) => (e.currentTarget.focus(), setResending(true))}
              >
                {emailFailed ? "Reintentar" : "Reenviar"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
              className="border-danger text-danger hover:bg-surface-raised"
            >
              Revocar
            </Button>
          </div>
        )}
      </div>
      {email && (
        <ConfirmDialog
          open={resending}
          onOpenChange={setResending}
          title={
            emailFailed
              ? `¿Reintentar el envío a ${email}?`
              : `¿Reenviar la invitación a ${email}?`
          }
          description="Le llega un correo nuevo con un enlace nuevo; el anterior deja de servir."
          confirmLabel={emailFailed ? "Sí, reintentar" : "Sí, reenviar"}
          onConfirm={() =>
            resendAction(fields({ shopId, invitationId, formToken }))
          }
          success={`Invitación reenviada a ${email}.`}
        />
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`¿Revocar la invitación de ${roleLabel}?`}
        description="El enlace deja de servir de inmediato. Si hace falta, puede crear otro."
        confirmLabel="Sí, revocar"
        destructive
        onConfirm={() => revokeAction(fields({ shopId, invitationId }))}
        success="Invitación revocada."
        onSuccess={() => setGone(true)}
      />
    </li>
  );
}

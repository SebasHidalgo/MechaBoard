"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fields } from "@/lib/use-action";
import { resendInvitationAction, revokeInvitationAction } from "../../actions";
import { Chip } from "../parts";

// An open invitation: its email again with a new link, or annulled; each confirmed first.
export function PendingRow({
  formToken,
  invitationId,
  shopName,
  personName,
  email,
  detail,
  failed,
}: {
  formToken: string;
  invitationId: string;
  shopName: string;
  personName: string;
  email: string;
  detail: string;
  failed: boolean;
}) {
  const [resending, setResending] = useState(false);
  const [revoking, setRevoking] = useState(false);
  return (
    <li className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto] lg:items-center lg:gap-6">
      <div className="min-w-0">
        <p className="truncate font-bold">{shopName}</p>
        <p className="truncate text-app-label text-ink-muted">{personName}</p>
      </div>
      <div className="min-w-0 text-app-label">
        <p className="break-all">{email}</p>
        <p className="text-ink-muted">{detail}</p>
        {failed && (
          <p className="mt-1.5">
            <Chip tone="danger">No se pudo enviar</Chip>
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 lg:justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={(e) => (e.currentTarget.focus(), setResending(true))}
        >
          {failed ? "Reintentar" : "Reenviar"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="px-3 text-danger"
          onClick={(e) => (e.currentTarget.focus(), setRevoking(true))}
        >
          Anular
        </Button>
      </div>
      <ConfirmDialog
        open={resending}
        onOpenChange={setResending}
        title={
          failed
            ? `¿Reintentar el envío a ${email}?`
            : `¿Reenviar la invitación a ${email}?`
        }
        description="Le llega un correo nuevo con un enlace nuevo; el anterior deja de servir. La fecha de vencimiento no cambia."
        confirmLabel={failed ? "Sí, reintentar" : "Sí, reenviar"}
        onConfirm={() =>
          resendInvitationAction(fields({ invitationId, formToken }))
        }
        success={`Invitación enviada a ${email}.`}
      />
      <ConfirmDialog
        open={revoking}
        onOpenChange={setRevoking}
        title={`¿Anular la invitación a ${email}?`}
        description={`El enlace deja de servir de inmediato y ${shopName} no se puede abrir con él. Si hace falta, puede invitar de nuevo.`}
        confirmLabel="Sí, anular"
        destructive
        eyebrow="El enlace deja de servir"
        onConfirm={() => revokeInvitationAction(fields({ invitationId }))}
        success="Invitación anulada."
      />
    </li>
  );
}

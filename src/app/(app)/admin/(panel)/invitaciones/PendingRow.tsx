"use client";

import { WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Email } from "@/components/ui/email";
import { fields } from "@/lib/use-action";
import { resendInvitationAction, revokeInvitationAction } from "../../actions";
import { INVITATION_GRID, Who, actionsClass, rowClass } from "../parts";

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
    <li id={`invitacion-${invitationId}`} className={rowClass(INVITATION_GRID)}>
      <Who shopName={shopName} personName={personName} />
      <div className="min-w-0 text-app-label">
        <p>
          <Email address={email} />
        </p>
        <p className="text-ink-muted">{detail}</p>
        {failed && (
          <p className="mt-1.5">
            <Badge tone="error" size="sm" tail={false} icon={WarningOctagon}>
              No se pudo enviar
            </Badge>
          </p>
        )}
      </div>
      <div className={actionsClass}>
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

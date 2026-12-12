"use client";

import { Envelope, LinkSimple } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Email } from "@/components/ui/email";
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
      data-live-key={invitationId}
      data-leaving={gone || undefined}
      className={cn(
        "grid grid-rows-[1fr] px-4 py-3.5",
        leaving,
        gone && "grid-rows-[0fr] border-transparent p-0 opacity-0",
      )}
    >
      <div className="grid gap-3 overflow-hidden md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="grid size-11 shrink-0 place-items-center rounded-pill border-2 border-dashed border-border-field bg-surface-paper"
          >
            {email ? (
              <Envelope weight="bold" className="size-5" />
            ) : (
              <LinkSimple weight="bold" className="size-5" />
            )}
          </span>
          <div className="min-w-0 pt-0.5">
            <p className="font-bold">
              {roleLabel}
              {email && (
                <span className="font-normal text-ink-muted">
                  {" "}
                  · <Email address={email} />
                </span>
              )}
            </p>
            {emailFailed && (
              <p className="text-app-label font-semibold text-danger">
                No se pudo enviar
              </p>
            )}
            <p className="text-app-label text-ink-muted">{detail}</p>
          </div>
        </div>
        {canRevoke && (
          <div className="flex gap-2 pl-14 md:pl-0">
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
              variant="ghost"
              size="sm"
              onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
              className="px-3 text-danger"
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
        title={`¿Revocar la invitación con el rol ${roleLabel}?`}
        description="El enlace deja de servir de inmediato. Si hace falta, puede crear otro."
        confirmLabel="Sí, revocar"
        destructive
        eyebrow="El enlace deja de servir"
        onConfirm={() => revokeAction(fields({ shopId, invitationId }))}
        success="Invitación revocada."
        onSuccess={() => setGone(true)}
      />
    </li>
  );
}

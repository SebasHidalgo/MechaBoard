"use client";

import {
  ArrowsClockwise,
  Check,
  Copy,
  LinkSimple,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fieldClass } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { crDay } from "@/lib/acceptance";
import { dayShown } from "@/lib/calendar";
import { receiptMessage, receiptWhatsApp } from "@/lib/receipt-link";
import { fields, useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { makeLinkAction, revokeLinkAction } from "../actions";

type Made = { link: string; expiresAt: string };

// The customer's link (docs/f2.md, R10, F2-J): made, shown once with WhatsApp and «Copiar enlace», replaced or revoked; the page lists every one.
export function CustomerLink({
  shopId,
  receptionId,
  formToken,
  live,
  closed,
  phone,
  whatsapp,
  vehicle,
}: {
  shopId: string;
  receptionId: string;
  formToken: string;
  // The link the customer holds now, as the page words it; null when none is live.
  live: { id: string; line: string } | null;
  // Why no new link: voided, or its customer erased; the live one may still be revoked.
  closed: string | null;
  phone: string | null;
  whatsapp: boolean;
  vehicle: {
    shopName: string;
    plate: string;
    noPlate: boolean;
    promisedAt: string;
  };
}) {
  const [made, setMade] = useState<Made | null>(null);
  const [asking, setAsking] = useState<"replace" | "revoke" | null>(null);
  const [copied, setCopied] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  // Shown once: the page left behind forgets it (docs/design-system.md, "Messages").
  useEffect(() => () => setMade(null), []);
  const make = () => makeLinkAction(fields({ shopId, receptionId, formToken }));
  const first = useAction(make, { success: "Enlace creado." });
  const shown = (answer: Awaited<ReturnType<typeof make>>) => {
    if (answer.ok) {
      setCopied(false);
      setMade(answer.data);
    }
    return answer;
  };
  const message =
    made &&
    receiptMessage({
      ...vehicle,
      promisedAt: new Date(vehicle.promisedAt),
      link: made.link,
    });
  const copy = async () => {
    if (!made) return;
    // Plain-http pages (the local e2e) have no clipboard API: the selection fallback.
    const ok = await navigator.clipboard?.writeText(made.link).then(
      () => true,
      () => false,
    );
    if (!ok) {
      linkField.current?.select();
      if (!document.execCommand("copy")) {
        toast.error("No pudimos copiar. Seleccione el enlace y cópielo.");
        return;
      }
    }
    setCopied(true);
    toast.success("Enlace copiado.");
  };
  return (
    <div className="grid gap-4">
      {made && message ? (
        <div
          role="status"
          className="@container grid gap-3 rounded-control border-2 border-border-strong bg-accent p-4"
        >
          <p className="font-bold">
            Enlace listo. Se muestra una sola vez y vence el{" "}
            <span className="numeric whitespace-nowrap">
              {dayShown(crDay(new Date(made.expiresAt)))}
            </span>
            .
          </p>
          <input
            ref={linkField}
            readOnly
            aria-label="Enlace del cliente"
            value={made.link}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(fieldClass, "min-h-tap text-app-label")}
          />
          <div className="grid gap-2 @md:grid-cols-2">
            {phone && whatsapp && (
              <Button asChild variant="ink">
                <a
                  href={receiptWhatsApp(phone, message)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsappLogo aria-hidden="true" weight="bold" />
                  Enviar por WhatsApp
                </a>
              </Button>
            )}
            <Button type="button" variant="outline" onClick={copy}>
              {copied ? (
                <Check aria-hidden="true" weight="bold" />
              ) : (
                <Copy aria-hidden="true" weight="bold" />
              )}
              {copied ? "Enlace copiado" : "Copiar enlace"}
            </Button>
          </div>
          {phone && !whatsapp && (
            <p className="text-app-label">
              El teléfono del cliente es fijo y no tiene WhatsApp: copie el
              enlace y envíelo como prefiera.
            </p>
          )}
        </div>
      ) : live ? (
        <p className="numeric text-ink-muted">{live.line}</p>
      ) : null}
      {closed && <p className="text-app-label text-ink-muted">{closed}</p>}
      {live ? (
        <div className="flex flex-wrap gap-2">
          {!closed && (
            <Button
              type="button"
              variant="outline"
              onClick={(e) => (e.currentTarget.focus(), setAsking("replace"))}
            >
              <ArrowsClockwise aria-hidden="true" weight="bold" />
              Crear enlace nuevo
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={(e) => (e.currentTarget.focus(), setAsking("revoke"))}
            className="px-3 text-danger"
          >
            Revocar
          </Button>
        </div>
      ) : (
        !closed && (
          <Button
            type="button"
            size="lg"
            className="w-full sm:w-auto sm:justify-self-start"
            disabled={first.pending}
            aria-busy={first.pending || undefined}
            onClick={async () => shown(await first.run())}
          >
            <LinkSimple aria-hidden="true" weight="bold" />
            {first.pending ? "Creando…" : "Crear enlace"}
          </Button>
        )
      )}
      <noscript>
        <p className="text-app-label text-ink-muted">
          Para crear y enviar el enlace, active JavaScript.
        </p>
      </noscript>
      {live && (
        <>
          <ConfirmDialog
            open={asking === "replace"}
            onOpenChange={(open) => setAsking(open ? "replace" : null)}
            title="¿Crear un enlace nuevo?"
            description="El enlace que tiene el cliente deja de servir de inmediato. El nuevo se muestra una sola vez, para enviarlo."
            confirmLabel="Sí, crear otro"
            eyebrow="El enlace anterior deja de servir"
            onConfirm={async () => shown(await make())}
            success="Enlace nuevo creado."
          />
          <ConfirmDialog
            open={asking === "revoke"}
            onOpenChange={(open) => setAsking(open ? "revoke" : null)}
            title="¿Revocar el enlace del cliente?"
            description="El cliente ya no podrá abrirlo. Si hace falta, puede crear otro."
            confirmLabel="Sí, revocar"
            destructive
            eyebrow="El enlace deja de servir"
            onConfirm={() =>
              revokeLinkAction(fields({ shopId, receptionId, linkId: live.id }))
            }
            success="Enlace revocado."
            onSuccess={() => setMade(null)}
          />
        </>
      )}
    </div>
  );
}

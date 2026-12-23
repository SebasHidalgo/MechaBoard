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
import { Notice } from "@/components/ui/notice";
import { toast } from "@/components/ui/toast";
import { fields, useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { makeLinkAction, revokeLinkAction } from "../actions";

// `drawn` once the page has shown it as the live one: gone from there after, someone else revoked or replaced it (F2-K).
type Made = {
  id: string;
  link: string;
  whatsapp: string | null;
  drawn?: true;
};

// Plain-http pages (the local e2e) have no clipboard API: the copy event carries the text instead.
function copyByEvent(text: string) {
  const put = (e: ClipboardEvent) => {
    e.clipboardData?.setData("text/plain", text);
    e.preventDefault();
  };
  document.addEventListener("copy", put);
  try {
    return document.execCommand("copy");
  } finally {
    document.removeEventListener("copy", put);
  }
}
async function copyText(text: string) {
  const ok = await navigator.clipboard?.writeText(text).then(
    () => true,
    () => false,
  );
  return ok || copyByEvent(text);
}
// Started inside the click, as Safari asks, and filled once the server answers; null where the browser has no ClipboardItem.
function copyWhenMade(link: Promise<string | null>) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write)
    return null;
  const blob = link.then((l) =>
    l === null
      ? Promise.reject(new Error("No link was made."))
      : new Blob([l], { type: "text/plain" }),
  );
  return navigator.clipboard
    .write([new ClipboardItem({ "text/plain": blob })])
    .then(
      () => true,
      () => false,
    );
}

// The customer's link (docs/f2.md, R10, F2-J, F2-J2): made and shown once with WhatsApp and «Copiar enlace», resent in one step, or revoked; the page lists every one.
export function CustomerLink({
  shopId,
  receptionId,
  formToken,
  live,
  before,
  closed,
  whatsapp,
  revokeOnly = false,
}: {
  shopId: string;
  receptionId: string;
  formToken: string;
  // The link the customer holds now, locked by wrong codes or not (F2-J5); null when none is live.
  live: { id: string; locked: boolean } | null;
  // One was made before and has ended (expired or revoked): «Reenviar enlace» replaces it in one step (F2-J3).
  before: boolean;
  // Why no new link: voided, or its customer erased; the live one may still be revoked.
  closed: string | null;
  // The customer's phone offers WhatsApp now (R1, F2-J2); the server's answer has the last word.
  whatsapp: boolean;
  // The customer has no email yet (F2-J4): nothing to send, but the live link may still be revoked.
  revokeOnly?: boolean;
}) {
  const [made, setMade] = useState<Made | null>(null);
  if (made && !made.drawn && live?.id === made.id)
    setMade({ ...made, drawn: true });
  if (made?.drawn && live?.id !== made.id) setMade(null);
  const [asking, setAsking] = useState<"resend" | "revoke" | null>(null);
  const [copied, setCopied] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  // Shown once: the page left behind forgets it (docs/design-system.md, "Messages").
  useEffect(() => () => setMade(null), []);
  const make = (via?: "whatsapp") =>
    makeLinkAction(
      fields({ shopId, receptionId, formToken, ...(via && { via }) }),
    );
  const first = useAction(() => make(), { success: "Enlace creado." });
  const shown = (answer: Awaited<ReturnType<typeof make>>) => {
    if (answer.ok) {
      setCopied(false);
      setMade(answer.data);
    }
    return answer;
  };
  const copy = async () => {
    if (!made) return;
    if (!(await copyText(made.link))) {
      linkField.current?.select();
      toast.error("No pudimos copiar. Seleccione el enlace y cópielo.");
      return;
    }
    setCopied(true);
    toast.success("Enlace copiado.");
  };
  // «Reenviar enlace»: the new link goes straight to WhatsApp, or to the clipboard for a phone without it.
  const resend = async () => {
    // Opened inside the click: a tab opened once the server answers is a blocked popup.
    const tab = whatsapp ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    let settle: (link: string | null) => void = () => {};
    const clip = whatsapp
      ? null
      : copyWhenMade(new Promise((r) => (settle = r)));
    let answer: Awaited<ReturnType<typeof make>>;
    try {
      answer = shown(await make(whatsapp ? "whatsapp" : undefined));
    } catch (e) {
      // No answer (no connection, an older page): nothing was made, so nothing opens or copies.
      tab?.close();
      settle(null);
      throw e;
    }
    const sent = answer.ok ? answer.data : null;
    settle(sent && !sent.whatsapp ? sent.link : null);
    // A tab the person closed while waiting goes nowhere: the panel's «Enviar por WhatsApp» stays.
    if (sent?.whatsapp && tab && !tab.closed) {
      tab.location.href = sent.whatsapp;
      toast.success("Enlace nuevo creado. Se abrió WhatsApp para enviarlo.");
      return answer;
    }
    tab?.close();
    if (!sent) return answer;
    if (sent.whatsapp) {
      toast.success("Enlace nuevo creado. Envíelo con «Enviar por WhatsApp».");
      return answer;
    }
    if ((await clip) || (await copyText(sent.link))) {
      setCopied(true);
      toast.success("Enlace nuevo creado y copiado.");
    } else
      toast.warning(
        "Enlace nuevo creado, pero no pudimos copiarlo. Cópielo con «Copiar enlace».",
      );
    return answer;
  };
  const again = useAction(resend);
  return (
    <div className="grid gap-4">
      {made && !live?.locked ? (
        <div
          role="status"
          className="@container grid gap-3 rounded-control border-2 border-border-strong bg-accent p-4"
        >
          <p className="font-bold">Enlace listo. Se muestra una sola vez.</p>
          <input
            ref={linkField}
            readOnly
            aria-label="Enlace del cliente"
            value={made.link}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(fieldClass, "min-h-tap text-app-label")}
          />
          <div className="grid gap-2 @md:grid-cols-2">
            {made.whatsapp && (
              <Button asChild variant="ink">
                <a
                  href={made.whatsapp}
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
          {!made.whatsapp && (
            <p className="text-app-label">
              El teléfono del cliente es fijo y no tiene WhatsApp: copie el
              enlace y envíelo como prefiera.
            </p>
          )}
        </div>
      ) : live ? (
        live.locked ? (
          <Notice tone="danger" title="Bloqueado por intentos fallidos">
            {`Se escribieron 10 códigos equivocados seguidos: el enlace ya no recibe códigos.${closed || revokeOnly ? "" : " Reenvíelo para que el cliente pueda entrar."}`}
          </Notice>
        ) : (
          <p className="text-ink-muted">El cliente tiene un enlace activo.</p>
        )
      ) : null}
      {closed && <p className="text-app-label text-ink-muted">{closed}</p>}
      {live ? (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {!closed && !revokeOnly && (
            <Button
              type="button"
              variant="outline"
              onClick={(e) => (e.currentTarget.focus(), setAsking("resend"))}
            >
              <ArrowsClockwise aria-hidden="true" weight="bold" />
              Reenviar enlace
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={(e) => (e.currentTarget.focus(), setAsking("revoke"))}
            // Its word on the column's edge once it wraps, its tap room past it.
            className="-mx-3.5 px-3 text-danger"
          >
            Revocar
          </Button>
        </div>
      ) : (
        !closed &&
        !revokeOnly &&
        (before ? (
          // The one before ended: nothing to confirm, the new one goes out as «Reenviar enlace» does.
          <Button
            type="button"
            size="lg"
            className="w-full sm:w-auto sm:justify-self-start"
            disabled={again.pending}
            aria-busy={again.pending || undefined}
            onClick={() => again.run()}
          >
            <ArrowsClockwise aria-hidden="true" weight="bold" />
            {again.pending ? "Creando…" : "Reenviar enlace"}
          </Button>
        ) : (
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
        ))
      )}
      <noscript>
        <p className="text-app-label text-ink-muted">
          Para crear y enviar el enlace, active JavaScript.
        </p>
      </noscript>
      {live && (
        <>
          <ConfirmDialog
            open={asking === "resend"}
            onOpenChange={(open) => setAsking(open ? "resend" : null)}
            title="¿Reenviar el enlace?"
            description={
              whatsapp
                ? "El enlace que se le envió antes deja de servir de inmediato. El nuevo se abre en WhatsApp, listo para enviarlo."
                : "El enlace que se le envió antes deja de servir de inmediato. El nuevo se copia, para que lo envíe como prefiera."
            }
            confirmLabel="Sí, reenviar"
            eyebrow="El enlace anterior deja de servir"
            onConfirm={resend}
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

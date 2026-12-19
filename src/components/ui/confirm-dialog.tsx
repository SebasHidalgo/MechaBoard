"use client";

import { CircleNotch } from "@phosphor-icons/react/dist/ssr";
import { Dialog } from "radix-ui";
import { useCallback, useRef } from "react";
import { useLiveHold } from "@/components/live/context";
import { useAction } from "@/lib/use-action";
import { withEmails } from "./email";
import { isToastEvent } from "./toast";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/shared/result";
import { Button } from "./button";

// The one confirmation for sensitive actions (docs/design-system.md, "Confirmations and feedback").
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = "Cancelar",
  destructive = false,
  eyebrow = "Confirme",
  blocked,
  onConfirm,
  success,
  onSuccess,
  other,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  // What happens, in a few words ("Sale del taller"): never a warning that is not true.
  eyebrow?: string;
  blocked?: string;
  onConfirm?: () => Promise<ActionResult<unknown>>;
  // The toast once the answer is a success, and what follows it.
  success?: string;
  onSuccess?: () => void;
  // A third way out, between cancelling and confirming («Salir sin guardar»): it closes the dialog first.
  other?: { label: string; onSelect: () => void };
}) {
  const confirm = useAction(
    onConfirm ?? (async () => ({ ok: true, data: null })),
    { success },
  );
  const pending = confirm.pending;
  // Open, the page under it stays as read: its confirmation reaches the server as the person saw it.
  useLiveHold(open);
  const change = (next: boolean) => {
    if (pending) return;
    onOpenChange(next);
  };
  const confirmNow = async () => {
    const answer = await confirm.run();
    // An older page, or a row changed elsewhere: the toast says what happened; nothing is left to confirm.
    if (!answer.ok && (answer.stale || answer.rowChanged))
      return onOpenChange(false);
    // A refusal is the toast over the dialog; the dialog stays, ready for another try.
    if (!answer.ok) return;
    onOpenChange(false);
    onSuccess?.();
  };
  const hold = (e: Event) => pending && e.preventDefault();
  // A toast over the dialog stays usable: touching it is not touching outside.
  const holdOutside = (e: CustomEvent<{ originalEvent: Event }>) => {
    const { originalEvent } = e.detail;
    const target = originalEvent.target;
    if (
      pending ||
      isToastEvent(originalEvent) ||
      (target instanceof Element && target.closest("[data-toaster]"))
    )
      e.preventDefault();
  };
  // Radix refocuses its own trigger, unused here: focus returns to whatever was active on open.
  const opener = useRef<HTMLElement | null>(null);
  const section = useRef<HTMLElement | null>(null);
  // Everything behind is inert while open, undone on unmount before Radix refocuses the opener.
  const inertBehind = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const behind = [...document.body.children].filter(
      (el) =>
        !el.contains(node) &&
        !el.hasAttribute("inert") &&
        !el.hasAttribute("data-toaster"),
    );
    for (const el of behind) el.setAttribute("inert", "");
    return () => {
      for (const el of behind) el.removeAttribute("inert");
    };
  }, []);
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-popover bg-surface-inverse/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          ref={inertBehind}
          onEscapeKeyDown={hold}
          onPointerDownOutside={holdOutside}
          onInteractOutside={holdOutside}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null;
            section.current = opener.current?.closest("section") ?? null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener.current?.isConnected) return opener.current.focus();
            // Its row is gone (changed elsewhere): the section's heading, never the page's start.
            const heading =
              section.current?.querySelector<HTMLElement>("h1, h2, h3");
            if (!heading?.isConnected) return;
            heading.tabIndex = -1;
            heading.focus();
          }}
          className={cn(
            "surface-app fixed inset-x-0 bottom-0 z-popover grid max-h-[calc(100svh-2rem)] w-full gap-4 overflow-y-auto rounded-t-panel border-2 bg-surface-paper px-5 pt-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-lifted outline-none data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in",
            // Centred by layout, never a transform: the animations touch only opacity and scale.
            "sm:inset-0 sm:m-auto sm:h-fit sm:w-[min(28rem,calc(100vw-2rem))] sm:rounded-panel sm:p-7 sm:data-[state=closed]:animate-dialog-out sm:data-[state=open]:animate-dialog-in",
            destructive ? "border-danger" : "border-border-strong",
          )}
        >
          <div className="grid gap-2">
            <p
              className={cn(
                "text-app-meta font-bold tracking-[0.12em] uppercase",
                destructive ? "text-danger" : "text-ink-muted",
              )}
            >
              {blocked ? "No se puede" : eyebrow}
            </p>
            <Dialog.Title className="font-display text-app-title font-extrabold text-balance wrap-break-word">
              {withEmails(title)}
            </Dialog.Title>
            {(blocked || description) && (
              <Dialog.Description className="wrap-break-word text-ink-muted">
                {withEmails(blocked ?? description)}
              </Dialog.Description>
            )}
            {!blocked && children}
          </div>
          {/* A third choice never fits one row beside the others: the three stack at every width, the main one first. */}
          <div
            className={cn(
              "flex flex-col-reverse gap-2 border-t-2 border-border-subtle pt-4",
              !(other && !blocked) && "sm:flex-row sm:justify-end",
            )}
          >
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={pending}
              >
                {blocked ? "Entendido" : cancelLabel}
              </Button>
            </Dialog.Close>
            {!blocked && other && (
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={pending}
                onClick={() => {
                  onOpenChange(false);
                  other.onSelect();
                }}
              >
                {other.label}
              </Button>
            )}
            {!blocked && (
              <Button
                type="button"
                variant={destructive ? "destructive" : "primary"}
                size="md"
                disabled={pending}
                aria-busy={pending || undefined}
                onClick={confirmNow}
                // Waiting keeps the button's colour: grey would read as refused.
                className={cn(
                  destructive
                    ? "disabled:border-danger disabled:bg-danger disabled:text-danger-ink"
                    : "disabled:border-border-strong disabled:bg-primary disabled:text-primary-foreground",
                )}
              >
                {pending && (
                  <CircleNotch
                    aria-hidden="true"
                    weight="bold"
                    className="animate-spin motion-reduce:animate-none"
                  />
                )}
                {pending ? "Un momento…" : confirmLabel}
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

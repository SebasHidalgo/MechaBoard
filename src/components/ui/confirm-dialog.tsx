"use client";

import { Dialog } from "radix-ui";
import { useCallback, useRef, useState } from "react";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/shared/result";
import { Button } from "./button";

// The one confirmation for sensitive actions. A bottom sheet on phones, a centred dialog on wider
// screens, both behind a backdrop; Radix traps focus, closes on Esc and the backdrop, and gives
// focus back to whatever opened it (the opener focuses itself first: Safari does not focus a
// button on tap). Reduced motion gets an instant change (globals.css clamps every animation).
// The sheet has no drag handle on purpose: the only maintained option for drag-to-close on iOS
// was shadcn's Drawer, whose library (vaul) declares itself unmaintained, and a handle that does
// not drag is worse than none. `blocked` replaces the confirm button with the reason.
// Confirming waits for the server: "Un momento…" until the answer, with Cancel, Esc and the
// backdrop doing nothing meanwhile. Success closes it with its toast; a refusal stays inside it.
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = "Cancelar",
  destructive = false,
  blocked,
  onConfirm,
  success,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  blocked?: string;
  onConfirm?: () => Promise<ActionResult<unknown>>;
  // The toast once the answer is a success, and what follows it.
  success?: string;
  onSuccess?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const confirm = useAction(
    onConfirm ?? (async () => ({ ok: true, data: null })),
    {
      success,
      errorToast: false,
    },
  );
  const pending = confirm.pending;
  const change = (next: boolean) => {
    if (pending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };
  const confirmNow = async () => {
    setError(null);
    const answer = await confirm.run();
    // A page from an older version: the toast says to reload; nothing is left to confirm here.
    if (!answer.ok && answer.stale) return onOpenChange(false);
    if (!answer.ok) return setError(answer.error);
    onOpenChange(false);
    onSuccess?.();
  };
  const hold = (e: Event) => pending && e.preventDefault();
  // Radix returns focus to its own trigger, which this dialog does not use: it remembers the
  // element that was active when it opened (the button or select) and gives focus back to it.
  const opener = useRef<HTMLElement | null>(null);
  // While it is open, everything behind it (the page, the sticky header, the bottom bar) is
  // inert: no tap, focus or screen reader reaches it. Undone when the dialog unmounts, before
  // Radix gives focus back to the opener.
  const inertBehind = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const behind = [...document.body.children].filter(
      (el) => !el.contains(node) && !el.hasAttribute("inert"),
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
          onPointerDownOutside={hold}
          onInteractOutside={hold}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
          className={cn(
            "surface-app fixed inset-x-0 bottom-0 z-popover grid max-h-[calc(100svh-2rem)] w-full gap-4 overflow-y-auto rounded-t-bezel border-3 bg-surface-raised px-5 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-lifted outline-none data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in",
            // Centred by layout (inset 0 + auto margins), so no transform ever moves it: the
            // enter and exit animations touch only opacity and scale.
            "sm:inset-0 sm:m-auto sm:h-fit sm:w-[min(28rem,calc(100vw-2rem))] sm:rounded-panel sm:p-6 sm:data-[state=closed]:animate-dialog-out sm:data-[state=open]:animate-dialog-in",
            destructive ? "border-danger" : "border-border-strong",
          )}
        >
          <div className="grid gap-2">
            <p
              className={cn(
                "text-app-label font-bold tracking-[0.14em] uppercase",
                destructive ? "text-danger" : "text-ink-muted",
              )}
            >
              {blocked
                ? "No se puede"
                : destructive
                  ? "Esto no se deshace"
                  : "Confirme"}
            </p>
            <Dialog.Title className="font-display text-app-title font-black text-balance font-stretch-88%">
              {title}
            </Dialog.Title>
            {(blocked || description) && (
              <Dialog.Description className="text-ink-muted">
                {blocked ?? description}
              </Dialog.Description>
            )}
            {!blocked && children}
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-control border-3 border-danger bg-surface-raised p-3 font-semibold text-danger"
            >
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
            {!blocked && (
              <Button
                type="button"
                variant={destructive ? "destructive" : "primary"}
                size="md"
                disabled={pending}
                aria-busy={pending || undefined}
                onClick={confirmNow}
              >
                {pending ? "Un momento…" : confirmLabel}
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

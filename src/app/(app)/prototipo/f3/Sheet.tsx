"use client";

import { X } from "@phosphor-icons/react/dist/ssr";
import { Dialog } from "radix-ui";
import { cn } from "@/lib/utils";

// A sheet from the bottom on phones, a centred panel from 640 px; ConfirmDialog's frame for a task.
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-popover bg-surface-inverse/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          className={cn(
            "surface-app fixed inset-x-0 bottom-0 z-popover grid max-h-[calc(100svh-2rem)] w-full content-start gap-4 overflow-y-auto rounded-t-panel border-2 border-border-strong bg-surface-paper px-5 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-lifted outline-none data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in",
            "sm:inset-0 sm:m-auto sm:h-fit sm:rounded-panel sm:p-7 sm:data-[state=closed]:animate-dialog-out sm:data-[state=open]:animate-dialog-in",
            wide
              ? "sm:w-[min(40rem,calc(100vw-2rem))]"
              : "sm:w-[min(30rem,calc(100vw-2rem))]",
          )}
        >
          <div className="flex items-start gap-3">
            <div className="grid min-w-0 flex-1 gap-1 pt-1.5">
              <Dialog.Title className="font-display text-app-title font-extrabold text-balance">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="text-ink-muted">
                  {description}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">
                  {title}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label="Cerrar"
              className="grid size-tap shrink-0 cursor-pointer place-items-center rounded-pill border-2 border-transparent hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken"
            >
              <X aria-hidden="true" weight="bold" className="size-5" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

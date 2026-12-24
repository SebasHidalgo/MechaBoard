"use client";

import { CircleNotch, X } from "@phosphor-icons/react/dist/ssr";
import { Dialog } from "radix-ui";
import { useRef } from "react";
import { useLiveHold } from "@/components/live/context";
import { Button } from "@/components/ui/button";
import type { Compared } from "@/lib/form-changes";
import { returnFocus, sectionsOf } from "@/lib/return-focus";
import type { Other } from "@/lib/step-values";
import { CompareList } from "./compare-list";

// Two saves of one form (F2-F2, F2-K2): field by field, theirs next to what this person typed; closing keeps both on screen.
export function ConflictDialog({
  open,
  onOpenChange,
  other,
  title,
  rows,
  also,
  saving = false,
  opener,
  onTheirs,
  onMine,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  other: Other;
  title: string;
  rows: readonly Compared[];
  also?: readonly { label: string; value: string }[];
  saving?: boolean;
  // The button that saves: a refused save opens this with nothing focused, its field or button held meanwhile, and a choice may take the button that opened it.
  opener: () => HTMLElement | null | undefined;
  onTheirs: () => void;
  onMine: () => void;
}) {
  const hold = (e: Event) => saving && e.preventDefault();
  // Open, the two versions stay as the person reads them (docs/realtime.md, rule 6).
  useLiveHold(open);
  const from = useRef<Element | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-popover bg-surface-inverse/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          onEscapeKeyDown={hold}
          onPointerDownOutside={hold}
          onInteractOutside={hold}
          onOpenAutoFocus={() => {
            from.current = document.activeElement;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            // A choice that drew the form again put the focus in it already.
            if (document.activeElement !== document.body) return;
            const had = from.current;
            const to =
              had instanceof HTMLElement &&
              had.isConnected &&
              had !== document.body
                ? had
                : (opener() ?? null);
            returnFocus(to, sectionsOf(to));
          }}
          className="surface-app fixed inset-x-0 bottom-0 z-popover grid max-h-[calc(100svh-2rem)] w-full gap-5 overflow-y-auto rounded-t-panel border-2 border-border-strong bg-surface-paper px-5 pt-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-lifted outline-none data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in sm:inset-0 sm:m-auto sm:h-fit sm:w-[min(40rem,calc(100vw-2rem))] sm:rounded-panel sm:p-7 sm:data-[state=closed]:animate-dialog-out sm:data-[state=open]:animate-dialog-in"
        >
          <div className="flex items-start gap-3">
            <div className="grid min-w-0 flex-1 gap-2">
              <p className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
                Elija con cuál se queda
              </p>
              <Dialog.Title className="font-display text-app-title font-extrabold text-balance">
                {title}
              </Dialog.Title>
              <Dialog.Description className="text-ink-muted">
                Lo que usted escribió sigue aquí. Nada cambia hasta que elija.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="md"
                disabled={saving}
                aria-label="Decidir después"
                className="-mt-1 -mr-2 px-2"
              >
                <X aria-hidden="true" weight="bold" />
              </Button>
            </Dialog.Close>
          </div>
          <CompareList other={other} rows={rows} also={also} />
          <div className="flex flex-col-reverse gap-2 border-t-2 border-border-subtle pt-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={saving}
              onClick={onTheirs}
            >
              Usar lo de {other.of}
            </Button>
            {/* Nothing of this person's differs: only theirs is left to load. */}
            {rows.length > 0 && (
              <Button
                type="button"
                size="md"
                disabled={saving}
                aria-busy={saving || undefined}
                onClick={onMine}
                className="disabled:border-border-strong disabled:bg-primary disabled:text-primary-foreground"
              >
                {saving && (
                  <CircleNotch
                    aria-hidden="true"
                    weight="bold"
                    className="animate-spin motion-reduce:animate-none"
                  />
                )}
                {saving ? "Guardando…" : "Guardar lo mío"}
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

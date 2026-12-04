"use client";

import {
  CircleAlert,
  CircleCheck,
  Info,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import {
  autoCloses,
  createToastStore,
  type Toast,
  type ToastSpec,
  type ToastVariant,
} from "@/lib/toast-store";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

// Answers to what a person asked for (docs/design-system.md, "Messages").
const store = createToastStore();

type Options = Pick<ToastSpec, "id" | "action">;
const show =
  (variant: ToastVariant) =>
  (text: string, options: Options = {}) =>
    store.push({ variant, text, ...options });

export const toast = {
  success: show("success"),
  info: show("info"),
  warning: show("warning"),
  error: show("error"),
  dismiss: store.dismiss,
};

const LOOK: Record<
  ToastVariant,
  { Icon: LucideIcon; card: string; icon: string }
> = {
  success: {
    Icon: CircleCheck,
    card: "border-border-strong bg-surface-raised text-ink",
    icon: "text-success",
  },
  info: {
    Icon: Info,
    card: "border-border-strong bg-surface-raised text-ink",
    icon: "text-ink",
  },
  warning: {
    Icon: TriangleAlert,
    card: "border-border-strong bg-warning text-warning-ink",
    icon: "text-warning-ink",
  },
  error: {
    Icon: CircleAlert,
    card: "border-danger bg-surface-raised text-ink",
    icon: "text-danger",
  },
};

// The same spot at every width: the top, under a shell's top bar (--toast-top, globals.css), where no keyboard covers it.
const REGION =
  "pointer-events-none fixed inset-x-0 top-(--toast-top) z-toast mx-auto flex w-[min(30rem,calc(100vw-1rem))] flex-col gap-2";
const CLOSE =
  "grid size-tap shrink-0 cursor-pointer place-items-center rounded-control focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus";

function ToastCard({
  variant,
  text,
  action,
  close,
  hold,
  className,
}: {
  variant: ToastVariant;
  text: ReactNode;
  action?: ReactNode;
  close: ReactNode;
  hold?: { pause: () => void; resume: () => void };
  className?: string;
}) {
  const look = LOOK[variant];
  return (
    <div
      role={autoCloses(variant) ? "status" : "alert"}
      data-variant={variant}
      onPointerEnter={hold?.pause}
      onPointerLeave={hold?.resume}
      onFocus={hold?.pause}
      onBlur={hold?.resume}
      className={cn(
        "pointer-events-auto flex w-full items-start gap-2 rounded-control border-2 py-1 pr-1 pl-3 font-sans text-app-body shadow-lifted",
        look.card,
        className,
      )}
    >
      <look.Icon
        aria-hidden="true"
        strokeWidth={2.5}
        className={cn("mt-3 size-5 shrink-0", look.icon)}
      />
      <p className="min-w-0 flex-1 py-2.5 font-semibold">{text}</p>
      {action}
      {close}
    </div>
  );
}

// A toast from the store: its text lands a moment after its box, so readers announce it.
function StoreToast({ toast: t }: { toast: Toast }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <ToastCard
      variant={t.variant}
      text={ready ? t.text : ""}
      hold={{
        pause: () => store.pause(t.id),
        resume: () => store.resume(t.id),
      }}
      action={
        t.action && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={t.action.run}
            className="min-h-tap shrink-0 cursor-pointer self-center rounded-control border-2 border-border-strong bg-surface-raised px-3 font-bold whitespace-nowrap text-ink focus-visible:outline-3 focus-visible:outline-focus"
          >
            {t.action.label}
          </button>
        )
      }
      close={
        <button
          type="button"
          aria-label="Cerrar aviso"
          // A toast never takes focus, not even from the pointer.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => store.dismiss(t.id)}
          className={CLOSE}
        >
          <X aria-hidden="true" strokeWidth={2.5} className="size-5" />
        </button>
      }
    />
  );
}

const none: Toast[] = [];

// Presses that began on a toast: a dialog checks here, since the toast may be gone by the click.
const fromToasts = new WeakSet<Event>();
export const isToastEvent = (e: Event) => fromToasts.has(e);

/** Once per surface: the region every toast shows in, a direct child of the body. */
export function Toaster() {
  const toasts = useSyncExternalStore(store.subscribe, store.list, () => none);
  const hydrated = useHydrated();
  if (!hydrated) return null;
  return createPortal(
    // aria-live keeps it readable behind a modal (aria-hidden skips live regions).
    <section
      data-toaster
      aria-label="Avisos"
      aria-live="off"
      className={REGION}
      onPointerDownCapture={(e) => fromToasts.add(e.nativeEvent)}
    >
      {toasts.map((t) => (
        <StoreToast key={t.key} toast={t} />
      ))}
    </section>,
    document.body,
  );
}

// What the server renders before the scripts: same place, same look; CSS closes and times it.
function SeedToast({
  variant,
  text,
  ref,
}: ToastSpec & { ref: Ref<HTMLElement> }) {
  const id = useId();
  return (
    <section
      ref={ref}
      data-toast-seed
      aria-label="Avisos"
      className={cn(REGION, "has-checked:hidden")}
    >
      <ToastCard
        variant={variant}
        text={text}
        className={autoCloses(variant) ? "toast-timer" : undefined}
        close={
          <>
            <input
              id={id}
              type="checkbox"
              aria-label="Cerrar aviso"
              className="peer sr-only"
            />
            <label
              htmlFor={id}
              aria-hidden="true"
              className={cn(
                CLOSE,
                "peer-focus-visible:outline-3 peer-focus-visible:outline-offset-[-3px] peer-focus-visible:outline-focus",
              )}
            >
              <X strokeWidth={2.5} className="size-5" />
            </label>
          </>
        }
      />
    </section>
  );
}

const RELOAD = { label: "Recargar", run: () => window.location.reload() };

/** An answer as a toast: the server renders it; once the scripts run, the store shows it. `stamp` marks each new answer. */
export function AnswerToast({
  variant,
  text,
  id,
  reload = false,
  stamp,
}: Omit<ToastSpec, "action"> & { reload?: boolean; stamp?: unknown }) {
  const hydrated = useHydrated();
  const seed = useRef<HTMLElement>(null);
  useEffect(() => {
    // The server's toast, closed or timed out before the scripts arrived, stays gone.
    if (settled(seed.current)) return;
    store.push({ variant, text, id, ...(reload && { action: RELOAD }) });
  }, [stamp, variant, text, id, reload]);
  if (hydrated) return null;
  return <SeedToast ref={seed} variant={variant} text={text} />;
}

/** A form's later answer that is only a field's problem: the form's earlier toast goes (docs/design-system.md). */
export function ToastGone({ id, stamp }: { id: string; stamp: unknown }) {
  useEffect(() => toast.dismiss(id), [id, stamp]);
  return null;
}

function settled(seed: HTMLElement | null) {
  const card = seed?.querySelector("[role]");
  return (
    !!seed &&
    (!!seed.querySelector("input:checked") ||
      (!!card && getComputedStyle(card).visibility === "hidden"))
  );
}

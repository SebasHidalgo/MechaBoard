"use client";

import {
  CheckCircle,
  Info,
  Warning,
  WarningOctagon,
  X,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import {
  autoCloses,
  createToastStore,
  type Toast,
  type ToastSpec,
  type ToastVariant,
} from "@/lib/toast-store";
import { withEmails } from "./email";
import { useToastDock } from "./toast-dock";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

// Answers to what a person asked for (docs/design-system.md, "Messages").
const store = createToastStore();
// A page: its path, and a reception's step. A search, a choice or an answer in the address is the same page.
const page = () => {
  const said = new URLSearchParams(location.search);
  return [
    location.pathname,
    said.get("recepcion") ?? "",
    said.get("paso") ?? "",
  ].join(" ");
};
// One that offers «Recargar» is about the app, whatever the page.
const say = (spec: ToastSpec) =>
  store.push(spec, spec.action ? undefined : page());

type Options = Pick<ToastSpec, "id" | "action">;
const show =
  (variant: ToastVariant) =>
  (text: string, options: Options = {}) =>
    say({ variant, text, ...options });

export const toast = {
  success: show("success"),
  info: show("info"),
  warning: show("warning"),
  error: show("error"),
  dismiss: store.dismiss,
};

// Icon and colour together, never vermilion; the words say the rest.
const LOOK: Record<ToastVariant, { Icon: Icon; card: string; icon: string }> = {
  success: {
    Icon: CheckCircle,
    card: "border-border-strong bg-surface-paper text-ink",
    icon: "text-success",
  },
  info: {
    Icon: Info,
    card: "border-border-strong bg-surface-paper text-ink",
    icon: "text-ink",
  },
  warning: {
    Icon: Warning,
    card: "border-warning bg-warning-soft text-ink",
    icon: "text-warning",
  },
  error: {
    Icon: WarningOctagon,
    card: "border-danger bg-danger-soft text-ink",
    icon: "text-danger",
  },
};

// The top, under a shell's top bar (--toast-top, globals.css), the page's gutter from its sides; on a phone, the scripts dock it over the bottom bars (toast-dock.ts).
const REGION =
  "pointer-events-none fixed right-0 left-(--toast-left) top-(--toast-top) z-toast mx-auto flex w-[min(30rem,calc(100vw_-_2_*_var(--toast-inset)))] flex-col gap-2";
// The cross's own air parts it from the words: with a phone's 16 px gutter, the words keep their width (M6 at 360 px; F2-H3).
const CLOSE =
  "-ml-2 grid size-tap shrink-0 cursor-pointer place-items-center rounded-pill hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus";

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
        "pointer-events-auto flex w-full items-start gap-2 rounded-panel border-2 py-1.5 pr-1.5 pl-4 font-sans text-app-body shadow-lifted",
        look.card,
        className ?? "animate-drop-in",
      )}
    >
      <look.Icon
        aria-hidden="true"
        weight="bold"
        className={cn("mt-3 size-5.5 shrink-0", look.icon)}
      />
      <p className="min-w-0 flex-1 py-2.5 font-semibold wrap-anywhere">
        {withEmails(text)}
      </p>
      {action}
      {close}
    </div>
  );
}

// A toast from the store: its words land a moment after its box, so readers announce them; their room is there from the start.
function StoreToast({ toast: t }: { toast: Toast }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <ToastCard
      variant={t.variant}
      text={
        ready ? (
          t.text
        ) : (
          <span aria-hidden="true" className="invisible">
            {withEmails(t.text)}
          </span>
        )
      }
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
            className="min-h-tap shrink-0 cursor-pointer self-center rounded-pill border-2 border-border-strong bg-surface-raised px-4 font-display text-[1.0625rem] font-extrabold whitespace-nowrap text-ink hover:bg-surface focus-visible:outline-3 focus-visible:outline-focus"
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
          <X aria-hidden="true" weight="bold" className="size-5" />
        </button>
      }
    />
  );
}

const none: Toast[] = [];

// Tells the store of each page the person comes to.
function WithItsPage() {
  const now = `${usePathname()}?${useSearchParams()}`;
  useEffect(() => store.leave(page()), [now]);
  return null;
}

// Presses that began on a toast: a dialog checks here, since the toast may be gone by the click.
const fromToasts = new WeakSet<Event>();
export const isToastEvent = (e: Event) => fromToasts.has(e);

/** Once per surface: the region every toast shows in, a direct child of the body. */
export function Toaster() {
  const toasts = useSyncExternalStore(store.subscribe, store.list, () => none);
  const hydrated = useHydrated();
  const region = useRef<HTMLElement>(null);
  useToastDock(region, toasts.at(-1)?.key);
  if (!hydrated) return null;
  return (
    <>
      <WithItsPage />
      {createPortal(
        // aria-live keeps it readable behind a modal (aria-hidden skips live regions).
        <section
          ref={region}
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
      )}
    </>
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
              <X weight="bold" className="size-5" />
            </label>
          </>
        }
      />
    </section>
  );
}

const RELOAD = { label: "Recargar", run: () => window.location.reload() };

/** An answer as a toast: the server renders it; once the scripts run, the store shows it. `stamp` marks each new answer; `from`, the address's parameters that carried it. */
export function AnswerToast({
  variant,
  text,
  id,
  reload = false,
  stamp,
  from,
}: Omit<ToastSpec, "action"> & {
  reload?: boolean;
  stamp?: unknown;
  from?: readonly string[];
}) {
  const hydrated = useHydrated();
  const seed = useRef<HTMLElement>(null);
  const fresh = useOnce([stamp, variant, text, id, reload]);
  useEffect(() => {
    if (!fresh()) return;
    if (from) forget(from);
    // The server's toast, closed or timed out before the scripts arrived, stays gone.
    if (settled(seed.current)) return;
    say({ variant, text, id, ...(reload && { action: RELOAD }) });
  }, [fresh, from, stamp, variant, text, id, reload]);
  if (hydrated) return null;
  return <SeedToast ref={seed} variant={variant} text={text} />;
}

/** A form's later answer that is only a field's problem: the form's earlier toast goes (docs/design-system.md). */
export function ToastGone({ id, stamp }: { id: string; stamp: unknown }) {
  const fresh = useOnce([id, stamp]);
  useEffect(() => {
    if (fresh()) toast.dismiss(id);
  }, [fresh, id, stamp]);
  return null;
}

// True once per answer: a page the router hid and shows again re-runs its effects (docs/design-system.md, "Messages").
function useOnce(answer: unknown[]) {
  const done = useRef<unknown[] | null>(null);
  return () => {
    const same =
      done.current?.length === answer.length &&
      done.current.every((v, i) => Object.is(v, answer[i]));
    done.current = answer;
    return !same;
  };
}

// The address drops an answer once it has shown: neither a reload nor Back shows it again.
function forget(params: readonly string[]) {
  const url = new URL(window.location.href);
  for (const p of params) url.searchParams.delete(p);
  if (url.href !== window.location.href)
    window.history.replaceState(null, "", url);
}

function settled(seed: HTMLElement | null) {
  const card = seed?.querySelector("[role]");
  return (
    !!seed &&
    (!!seed.querySelector("input:checked") ||
      (!!card && getComputedStyle(card).visibility === "hidden"))
  );
}

// The toasts on screen and their timers (docs/design-system.md, "Messages").

export type ToastVariant = "success" | "info" | "warning" | "error";

export type ToastSpec = {
  variant: ToastVariant;
  text: string;
  // One per answer: a later answer with the same id replaces it. Defaults to the text.
  id?: string;
  action?: { label: string; run: () => void };
};

export type Toast = ToastSpec & { id: string; key: number };

const AUTO_CLOSE_MS = 5000;
export const autoCloses = (variant: ToastVariant) =>
  variant === "success" || variant === "info";

type Timer = {
  left: number;
  started: number;
  handle?: ReturnType<typeof setTimeout>;
};

export function createToastStore() {
  let toasts: Toast[] = [];
  let keys = 0;
  const timers = new Map<string, Timer>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  const stop = (id: string) => {
    clearTimeout(timers.get(id)?.handle);
    timers.delete(id);
  };
  const start = (id: string, left: number) => {
    const timer: Timer = { left, started: Date.now() };
    timer.handle = setTimeout(() => dismiss(id), left);
    timers.set(id, timer);
  };
  function dismiss(id: string) {
    stop(id);
    const before = toasts.length;
    toasts = toasts.filter((t) => t.id !== id);
    if (toasts.length !== before) emit();
  }

  return {
    list: () => toasts,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    push(spec: ToastSpec) {
      const id = spec.id ?? spec.text;
      const next: Toast = { ...spec, id, key: ++keys };
      const at = toasts.findIndex((t) => t.id === id);
      toasts =
        at === -1
          ? [...toasts, next]
          : toasts.map((t, i) => (i === at ? next : t));
      stop(id);
      if (autoCloses(spec.variant)) start(id, AUTO_CLOSE_MS);
      emit();
      return id;
    },
    dismiss,
    pause(id: string) {
      const timer = timers.get(id);
      if (!timer?.handle) return;
      clearTimeout(timer.handle);
      timers.set(id, {
        left: timer.left - (Date.now() - timer.started),
        started: 0,
      });
    },
    resume(id: string) {
      const timer = timers.get(id);
      if (!timer || timer.handle) return;
      start(id, timer.left);
    },
  };
}

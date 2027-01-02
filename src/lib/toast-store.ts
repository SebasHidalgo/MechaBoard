// The toasts on screen and their timers (docs/design-system.md, "Messages").

export type ToastVariant = "success" | "info" | "warning" | "error";

export type ToastSpec = {
  variant: ToastVariant;
  text: string;
  // One per answer: a later answer with the same id replaces it. Defaults to the text.
  id?: string;
  // «Recargar»: about the app, whatever the page and the form that heard it.
  action?: { label: string; run: () => void };
};

// `at`: the page it was said on, for one that stays until it is closed and is about that page.
export type Toast = ToastSpec & { id: string; key: number; at?: string };

// One for all of them.
const APP = "version-nueva";
// What a search writes in the address as it is typed: still the same page.
const TYPED = ["q", "buscar"];
/** The page an address is of: another choice, step or answer in it is another. */
export function pageOf({ pathname, search }: Pick<URL, "pathname" | "search">) {
  const said = new URLSearchParams(search);
  for (const name of TYPED) said.delete(name);
  said.sort();
  return `${pathname}?${said}`;
}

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
    push(spec: ToastSpec, at?: string) {
      if (spec.action && spec.id) dismiss(spec.id);
      const id = spec.action ? APP : (spec.id ?? spec.text);
      const next: Toast = {
        ...spec,
        id,
        key: ++keys,
        ...(!spec.action && !autoCloses(spec.variant) && { at }),
      };
      // What worked says the last thing that did: several in a row never pile up over the page; what asks for something stays.
      if (spec.variant === "success")
        for (const t of toasts)
          if (t.variant === "success" && t.id !== id) dismiss(t.id);
      toasts = toasts.some((t) => t.id === id)
        ? toasts.map((t) => (t.id === id ? next : t))
        : [...toasts, next];
      stop(id);
      if (autoCloses(spec.variant)) start(id, AUTO_CLOSE_MS);
      emit();
      return id;
    },
    dismiss,
    /** What is no longer so goes, whoever said it. */
    unsay(text: string) {
      for (const t of toasts) if (t.text === text) dismiss(t.id);
    },
    /** What did not work goes with the page it was said on, however the person leaves it. */
    leave(here: string) {
      for (const { id, at } of toasts)
        if (at !== undefined && at !== here) dismiss(id);
    },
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

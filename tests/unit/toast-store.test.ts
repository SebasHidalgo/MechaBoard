import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createToastStore } from "@/lib/toast-store";

// Answers as toasts (docs/design-system.md, "Messages"): who closes them, and when.
let store: ReturnType<typeof createToastStore>;
beforeEach(() => {
  vi.useFakeTimers();
  store = createToastStore();
});
afterEach(() => vi.useRealTimers());

const texts = () => store.list().map((t) => t.text);

describe("toast timing", () => {
  it("closes a success after 5 seconds, not before", () => {
    store.push({ variant: "success", text: "Datos del taller guardados." });
    vi.advanceTimersByTime(4999);
    expect(texts()).toEqual(["Datos del taller guardados."]);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual([]);
  });

  it("closes an info after 5 seconds too", () => {
    store.push({ variant: "info", text: "Le mandamos otro código." });
    vi.advanceTimersByTime(5000);
    expect(texts()).toEqual([]);
  });

  it.each(["error", "warning"] as const)(
    "keeps an %s until the person closes it",
    (variant) => {
      const id = store.push({ variant, text: "No pudimos guardar." });
      vi.advanceTimersByTime(60_000);
      expect(texts()).toEqual(["No pudimos guardar."]);
      store.dismiss(id);
      expect(texts()).toEqual([]);
    },
  );

  it("pauses while hovered or focused, and finishes the rest after", () => {
    const id = store.push({ variant: "success", text: "Rol cambiado." });
    vi.advanceTimersByTime(3000);
    store.pause(id);
    vi.advanceTimersByTime(30_000);
    expect(texts()).toEqual(["Rol cambiado."]);
    store.resume(id);
    vi.advanceTimersByTime(1999);
    expect(texts()).toEqual(["Rol cambiado."]);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual([]);
  });
});

describe("one toast per answer", () => {
  it("replaces an answer with the next one from the same place", () => {
    store.push({
      variant: "warning",
      text: "Su código venció.",
      id: "codigo",
    });
    store.push({
      variant: "success",
      text: "Le mandamos otro código.",
      id: "codigo",
    });
    expect(store.list()).toEqual([
      expect.objectContaining({
        id: "codigo",
        variant: "success",
        text: "Le mandamos otro código.",
      }),
    ]);
    vi.advanceTimersByTime(5000);
    expect(texts()).toEqual([]);
  });

  it("does not stack the same message twice", () => {
    store.push({ variant: "error", text: "Sin conexión." });
    store.push({ variant: "error", text: "Sin conexión." });
    expect(texts()).toEqual(["Sin conexión."]);
  });

  it("restarts the timer when a success replaces one", () => {
    store.push({ variant: "success", text: "Guardado.", id: "a" });
    vi.advanceTimersByTime(4000);
    store.push({ variant: "success", text: "Guardado otra vez.", id: "a" });
    vi.advanceTimersByTime(4000);
    expect(texts()).toEqual(["Guardado otra vez."]);
    vi.advanceTimersByTime(1000);
    expect(texts()).toEqual([]);
  });

  it("stops a success's timer when an error takes its place", () => {
    store.push({ variant: "success", text: "Enviado.", id: "f" });
    store.push({ variant: "error", text: "No salió.", id: "f" });
    vi.advanceTimersByTime(10_000);
    expect(texts()).toEqual(["No salió."]);
  });

  it("tells its listeners about every change", () => {
    const seen = vi.fn();
    store.subscribe(seen);
    const id = store.push({ variant: "error", text: "Algo falló." });
    store.dismiss(id);
    expect(seen).toHaveBeenCalledTimes(2);
  });
});

describe("what did not work", () => {
  it("goes with the page it was said on, whoever said it", () => {
    store.push({ variant: "warning", text: "No se quitó" }, "/app/a?paso=7");
    store.push({ variant: "error", text: "No se pudo", id: "a" }, "/app/a");
    store.leave("/app/a?paso=7");
    expect(store.list().map((t) => t.text)).toEqual(["No se quitó"]);
    store.leave("/app/a?paso=8");
    expect(store.list()).toEqual([]);
  });

  it("is said again on another page as that page's own", () => {
    store.push({ variant: "error", text: "No se pudo", id: "a" }, "/app/a");
    store.push({ variant: "error", text: "No se pudo", id: "a" }, "/app/b");
    store.leave("/app/b");
    expect(store.list()).toHaveLength(1);
  });

  it("is all that goes: what worked closes by itself, on any page", () => {
    store.push({ variant: "success", text: "Se guardó" }, "/app/a");
    store.push({ variant: "info", text: "Su rol cambió" }, "/app/a");
    store.leave("/app/b");
    expect(store.list()).toHaveLength(2);
  });
});

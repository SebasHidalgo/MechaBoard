import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createToastStore, pageOf } from "@/lib/toast-store";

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

  it("several things that worked in a row: the last one alone, with its own 5 seconds", () => {
    store.push({ variant: "success", text: "La orden pasó a «Diagnóstico»." });
    vi.advanceTimersByTime(3000);
    store.push({ variant: "success", text: "Mecánico cambiado." });
    store.push({ variant: "success", text: "La orden está lista." });
    expect(texts()).toEqual(["La orden está lista."]);
    vi.advanceTimersByTime(4999);
    expect(texts()).toEqual(["La orden está lista."]);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual([]);
  });

  it("what worked never takes away what asks for an answer, nor what the person is told", () => {
    store.push({ variant: "error", text: "No se pudo." }, "/app/a");
    store.push({ variant: "warning", text: "La orden cambió." }, "/app/a");
    store.push({ variant: "info", text: "Su rol cambió." });
    store.push({ variant: "success", text: "Guardado." });
    store.push({ variant: "success", text: "Enviado." });
    expect(texts()).toEqual([
      "No se pudo.",
      "La orden cambió.",
      "Su rol cambió.",
      "Enviado.",
    ]);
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

  it("stays when it is about the app, once for every form that hears it, in place of that form's own", () => {
    const stale = {
      variant: "warning" as const,
      text: "Hay una versión nueva",
      action: { label: "Recargar", run: () => {} },
    };
    store.push({ variant: "error", text: "No se pudo", id: "a" }, "/app/a");
    store.push({ ...stale, id: "a" }, "/app/a");
    store.leave("/app/b");
    store.push({ ...stale, id: "b" }, "/app/b");
    store.push(stale, "/app/b");
    store.leave("/app/c");
    expect(texts()).toEqual(["Hay una versión nueva"]);
  });
});

describe("the page a toast was said on", () => {
  const at = (href: string) => pageOf(new URL(href, "http://taller.test"));
  const step = "/app/recibir?recepcion=1&paso=2";

  it("is the same while a search is typed on it", () => {
    expect(at(`${step}&cambiar=1&q=luis`)).toBe(at(`${step}&cambiar=1`));
    expect(at(`${step}&q=1-2345&buscar=1`)).toBe(at(step));
    expect(at("/app/clientes?q=mora")).toBe(at("/app/clientes"));
  });

  it.each([
    ["another path", "/app/clientes/1", "/app/clientes/2"],
    ["another step", step, "/app/recibir?recepcion=1&paso=3"],
    ["an answer the address carries", step, `${step}&aviso=dueno-cambiado`],
    ["an owner chosen", `${step}&q=luis`, `${step}&dueno=1`],
    ["a new customer cancelled", `${step}&nuevo=1&q=luis`, `${step}&q=luis`],
    [
      "a new vehicle cancelled",
      "/app/recibir?placa=A&agregar=1",
      "/app/recibir?placa=A",
    ],
    ["another plate", "/app/recibir?placa=A", "/app/recibir?placa=B"],
    [
      "another make",
      "/admin/catalogo/nombres?marca=a",
      "/admin/catalogo/nombres?marca=b",
    ],
  ])("is another with %s", (_, before, after) => {
    expect(at(after)).not.toBe(at(before));
  });
});

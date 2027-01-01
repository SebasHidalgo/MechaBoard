import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_CONNECTION, STALE_VERSION, staleSafe } from "@/lib/stale-action";
import { toasts } from "@/lib/toasts";

// A deploy while the page was open: the action the page knows is gone (docs/tenancy.md).
const beacon = vi.fn(() => true);
beforeEach(() => {
  beacon.mockClear();
  vi.stubGlobal("navigator", { sendBeacon: beacon });
});

type FormAction = (prev: unknown, form: FormData) => Promise<unknown>;

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  f.set("$ACTION_ID_abc", "");
  return f;
};

describe("staleSafe", () => {
  it("answers an unknown action with the new-version message, keeping what was typed", async () => {
    const action = staleSafe<FormAction>(async () => {
      throw new UnrecognizedActionError("gone");
    });
    expect(await action(null, form({ name: "Ana" }))).toEqual({
      ok: false,
      stale: true,
      error:
        "Hay una versión nueva de MechaBoard. Recargue la página para seguir.",
      values: { name: "Ana" },
    });
    expect(STALE_VERSION).toContain("Recargue la página");
    expect(beacon).toHaveBeenCalledWith("/version-nueva");
  });

  it("lets every other error through", async () => {
    const boom = new Error("boom");
    const action = staleSafe<FormAction>(async () => {
      throw boom;
    });
    await expect(action(null, form({}))).rejects.toBe(boom);
    expect(beacon).not.toHaveBeenCalled();
  });

  it("is the same function for the same action, so React keeps its state", () => {
    const action = async () => ({ ok: true as const, data: null });
    expect(staleSafe(action)).toBe(staleSafe(action));
  });

  it("keeps the markers that let the form post before the scripts load", () => {
    // A server reference as React's client builds it: its markers read `this`.
    const known = new WeakSet<object>();
    const reference = Object.assign(
      async () => ({ ok: true as const, data: null }),
      {
        $$FORM_ACTION(this: object, prefix: string) {
          return { name: known.has(this) ? `$ACTION_ID_x${prefix}` : "lost" };
        },
        $$IS_SIGNATURE_EQUAL(this: object) {
          return known.has(this);
        },
      },
    );
    known.add(reference);
    const original = reference.bind;
    Object.defineProperty(reference, "bind", {
      value(this: typeof reference, ...args: unknown[]) {
        const bound = Object.assign(
          original.apply(this, args as [unknown, ...unknown[]]),
          {
            $$FORM_ACTION: (p: string) => ({ name: `bound${p}` }),
          },
        );
        return bound;
      },
    });
    const wrapped = staleSafe(reference) as unknown as typeof reference;
    expect(wrapped.$$FORM_ACTION.call(wrapped, "1")).toEqual({
      name: "$ACTION_ID_x1",
    });
    expect(wrapped.$$IS_SIGNATURE_EQUAL.call(wrapped)).toBe(true);
    // React binds the previous state before it reads the markers of the bound action.
    const bound = (wrapped.bind as (...a: unknown[]) => typeof reference)(
      null,
      "state",
    );
    expect(bound.$$FORM_ACTION("2")).toEqual({ name: "bound2" });
  });
});

// «No hay conexión…», said by any form or dialog of the page: once the server answers this person, it is no longer so.
describe("what was said of the connection", () => {
  const texts = () => toasts.list().map((t) => t.text);
  const offline = staleSafe<FormAction>(async () => {
    throw new TypeError("Failed to fetch");
  });
  beforeEach(() => {
    for (const { id } of toasts.list()) toasts.dismiss(id);
    toasts.push({ variant: "error", text: NO_CONNECTION, id: "nombre" });
    toasts.push({ variant: "error", text: NO_CONNECTION });
    toasts.push({ variant: "error", text: "Ese nombre ya existe." });
  });

  it("goes with the next answer that lands, a refusal too, and nothing else goes with it", async () => {
    for (const ok of [true, false]) {
      toasts.push({ variant: "error", text: NO_CONNECTION, id: "nombre" });
      await staleSafe<FormAction>(async () => ({ ok }))(null, form({}));
      expect(texts()).toEqual(["Ese nombre ya existe."]);
    }
  });

  it("goes with an answer that leaves the page too: a redirect reached the server", async () => {
    const away = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;push;/app;303;",
    });
    const action = staleSafe<FormAction>(async () => {
      throw away;
    });
    await expect(action(null, form({}))).rejects.toBe(away);
    expect(texts()).toEqual(["Ese nombre ya existe."]);
  });

  it("stays while nothing reaches the server", async () => {
    await offline(null, form({}));
    expect(texts()).toEqual([
      NO_CONNECTION,
      NO_CONNECTION,
      "Ese nombre ya existe.",
    ]);
  });
});

it("tells who asked of each answer that came, with what was sent: the page drawn again may no longer have the form", async () => {
  const heard = vi.fn();
  const sent = form({ receptionId: "r-1" });
  const answer = { ok: false as const, error: "Otra persona ya recibió." };
  await staleSafe<FormAction>(async () => answer, heard)(null, sent);
  expect(heard).toHaveBeenCalledExactlyOnceWith(answer, null, sent);

  heard.mockClear();
  await staleSafe<FormAction>(async () => {
    throw new TypeError("Failed to fetch");
  }, heard)(null, sent);
  expect(heard).not.toHaveBeenCalled();
});

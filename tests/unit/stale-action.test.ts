import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { STALE_VERSION, staleSafe } from "@/lib/stale-action";

// A new version was deployed while the page was open: the action the page knows is gone. The
// answer becomes an ordinary refusal the form shows itself, and the server hears about it once.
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

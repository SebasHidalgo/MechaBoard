import { unstable_isUnrecognizedActionError } from "next/navigation";
import { brand } from "@/lib/brand";
import type { ActionResult } from "@/shared/result";

// A new version was deployed while the page was open: the server no longer knows the page's
// action (Next's UnrecognizedActionError). The person reloads; nothing else can help.
export const STALE_VERSION = `Hay una versión nueva de ${brand.name}. Recargue la página para seguir.`;

export const isStaleAction = (e: unknown) =>
  unstable_isUnrecognizedActionError(e);

// The server hears about it once per page, at the info level (src/app/version-nueva).
let reported = false;
export function reportStale() {
  if (reported) return;
  reported = true;
  navigator.sendBeacon?.("/version-nueva");
}

// The text fields of the form that was sent, without React's own ($ACTION_…).
const sentValues = (args: unknown[]) => {
  const form = args.at(-1);
  if (!(form instanceof FormData)) return undefined;
  return Object.fromEntries(
    [...form].filter(
      (e): e is [string, string] =>
        typeof e[1] === "string" && !e[0].startsWith("$ACTION_"),
    ),
  );
};

// React keeps a form postable before the page's scripts load through these markers of a server
// action, read with the action as `this`, and binds the previous state with the action's own
// bind. The wrapper hands them over from the action itself.
const MARKERS = ["$$FORM_ACTION", "$$IS_SIGNATURE_EQUAL"] as const;

type AnyAction = (...args: never[]) => Promise<unknown>;
const wrapped = new WeakMap<AnyAction, AnyAction>();

/**
 * The action a form passes to useActionState: an unknown action answers as an ordinary refusal
 * (`stale`), shown in the form's own alert with what was typed, never as the error page.
 */
export function staleSafe<A extends AnyAction>(action: A): A {
  const known = wrapped.get(action);
  if (known) return known as A;
  const safe = async (...args: Parameters<A>) => {
    try {
      return await action(...args);
    } catch (e) {
      if (!isStaleAction(e)) throw e;
      reportStale();
      const answer: ActionResult<never> & { stale: true } = {
        ok: false,
        stale: true,
        error: STALE_VERSION,
      };
      const values = sentValues(args);
      return values ? { ...answer, values } : answer;
    }
  };
  const source = action as unknown as Record<string, unknown>;
  for (const marker of MARKERS) {
    const value = source[marker];
    if (typeof value === "function")
      Object.defineProperty(safe, marker, { value: value.bind(action) });
  }
  if (typeof source.$$FORM_ACTION === "function")
    Object.defineProperty(safe, "bind", {
      value: (thisArg: unknown, ...bound: unknown[]) =>
        staleSafe(
          (action.bind as (...a: unknown[]) => AnyAction)(thisArg, ...bound),
        ),
    });
  wrapped.set(action, safe as unknown as AnyAction);
  return safe as unknown as A;
}

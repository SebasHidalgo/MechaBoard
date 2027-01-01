import { unstable_isUnrecognizedActionError } from "next/navigation";
import { brand } from "@/lib/brand";
import { toasts } from "@/lib/toasts";
import type { ActionResult } from "@/shared/result";

// The server no longer knows the page's action after a deploy (Next's UnrecognizedActionError).
export const STALE_VERSION = `Hay una versión nueva de ${brand.name}. Recargue la página para seguir.`;

export const isStaleAction = (e: unknown) =>
  unstable_isUnrecognizedActionError(e);

export const NO_CONNECTION =
  "No hay conexión. Revise su internet e intente de nuevo.";
// The request never reached the server: fetch rejects with a TypeError, by the Fetch standard.
export const isNetworkFailure = (e: unknown) => e instanceof TypeError;
/** The server answered this person: what any form or dialog said of the connection is no longer so. */
export const reached = () => toasts.unsay(NO_CONNECTION);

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

// React's markers that keep a form postable without scripts; they read the action as `this`.
const MARKERS = ["$$FORM_ACTION", "$$IS_SIGNATURE_EQUAL"] as const;

type AnyAction = (...args: never[]) => Promise<unknown>;
const wrapped = new WeakMap<AnyAction, AnyAction>();

/** For useActionState: an action this deploy no longer knows answers as a `stale` refusal. */
// `heard` gets each answer that came: the page drawn again in it may no longer have the form.
export function staleSafe<A extends AnyAction>(
  action: A,
  heard?: (answer: Awaited<ReturnType<A>>, ...sent: Parameters<A>) => void,
): A {
  const known = wrapped.get(action);
  if (known) return known as A;
  const safe = async (...args: Parameters<A>) => {
    try {
      const answer = (await action(...args)) as Awaited<ReturnType<A>>;
      reached();
      heard?.(answer, ...args);
      return answer;
    } catch (e) {
      if (isNetworkFailure(e)) {
        const values = sentValues(args);
        const offline: ActionResult<never> = {
          ok: false,
          error: NO_CONNECTION,
        };
        return values ? { ...offline, values } : offline;
      }
      reached();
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

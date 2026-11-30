import "server-only";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { ZodObject, type z } from "zod";
import { currentUser, requireShopSession } from "@/server/auth/session";
import { formStore, sqlState } from "@/server/db";
import { logStep, logUnexpected } from "@/server/log";
import {
  COULD_NOT_SAVE,
  describeError,
  unexpectedMessage,
} from "@/server/modules/shops/messages";
import type { ActionResult, FieldErrors } from "@/shared/result";
import { FORM_TOKEN, once, type OnceStore } from "./once";
import { Refusal } from "./refusal";

// The three ways to build a server action; tests/unit/actions.test.ts checks that every export of a
// "use server" file comes from one of them. Each validates its form with a Zod schema, answers an
// ActionResult and never throws, except Next's own redirect and notFound. A failure carries the
// text fields as sent (`values`), for an uncontrolled form to show again (docs/tenancy.md).

type Kind = "public" | "session" | "shop";
// Every built action carries its kind under this global symbol; the guardian reads it.
const BUILT = Symbol.for("mechaboard.action");
// And the name of its one-time token, when it creates or sends something.
const ONCE = Symbol.for("mechaboard.once");

export { Refusal };

// A refusal's code in the logs: its class, and the case it names; the database's code if any.
const reasonOf = (e: Error) => {
  const reason = (e as { reason?: unknown }).reason;
  return typeof reason === "string" ? `${e.name}:${reason}` : e.name;
};

/** @internal */
export const STALE_PAGE = "Esta página es de otro taller. Vuelva a cargarla.";

type Spec<S extends z.ZodType, T = unknown> = {
  schema: S;
  // The words for each field that does not pass; a hidden one gets the generic refusal.
  fields?: Partial<Record<string, string>>;
  revalidate?: [path: string, type?: "layout" | "page"][];
  // Its one-time token's name (docs/forms.md), or a name only some inputs take.
  once?: string | { name: string; when: (input: z.output<S>) => boolean };
  onceStore?: () => Promise<OnceStore>;
  // Where a success posted before the page's scripts lands: a 303, so a reload is a GET.
  after?: (data: NoInfer<T>, input: z.output<S>) => string;
};

// Called directly (form), as a form's action whose answer React ignores, or through
// useActionState (previous answer, form), which infers from the last signature.
type Action<T> = {
  (form: FormData): Promise<ActionResult<T>>;
  (form: FormData): Promise<void>;
  (previous: ActionResult<T> | null, form: FormData): Promise<ActionResult<T>>;
};

const formOf = (args: unknown[]) =>
  (args[1] ?? args[0]) as FormData | undefined;

// The text fields a person sent, without React's own ($ACTION_…) or the form's token.
const sentValues = (form: FormData) =>
  Object.fromEntries(
    [...form].filter(
      (e): e is [string, string] =>
        typeof e[1] === "string" &&
        !e[0].startsWith("$ACTION_") &&
        e[0] !== FORM_TOKEN,
    ),
  );
const onceName = <S extends z.ZodType>(
  spec: Spec<S, never>["once"],
  input: z.output<S>,
) => (typeof spec === "string" ? spec : spec?.when(input) ? spec.name : null);
// The page's scripts post an action with this header; a form posted before them has none.
const withScripts = async () => (await headers()).has("next-action");

function run<S extends z.ZodType, T>(
  kind: Kind,
  spec: Spec<S, T>,
  body: (form: FormData) => Promise<(input: z.output<S>) => Promise<T>>,
): Action<T> {
  const revalidate = () => {
    for (const [path, type] of spec.revalidate ?? [])
      revalidatePath(path, type);
  };
  const action = async (...args: unknown[]): Promise<ActionResult<T>> => {
    const form = formOf(args) ?? new FormData();
    const values = sentValues(form);
    try {
      const fn = await body(form);
      const parsed = spec.schema.safeParse(Object.fromEntries(form));
      if (!parsed.success) {
        const fieldErrors: FieldErrors = {};
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0] ?? "form");
          fieldErrors[field] ??= spec.fields?.[field] ?? COULD_NOT_SAVE;
        }
        // A form's keys are the sender's to choose: only the names the code declares are logged.
        const declared = new Set([
          ...Object.keys(spec.fields ?? {}),
          ...(spec.schema instanceof ZodObject
            ? Object.keys(spec.schema.shape)
            : []),
        ]);
        logStep("action.rejected", {
          kind,
          reason: "invalid",
          invalid: Object.keys(fieldErrors).length,
          fields: Object.keys(fieldErrors)
            .filter((f) => declared.has(f))
            .join(","),
        });
        return {
          ok: false,
          error: Object.values(fieldErrors)[0] ?? COULD_NOT_SAVE,
          fieldErrors,
          values,
        };
      }
      const name = onceName(spec.once, parsed.data);
      const data = name
        ? await once(
            {
              form: name,
              token: form.get(FORM_TOKEN),
              fields: values,
              store: await (spec.onceStore?.() ?? formStore),
            },
            () => fn(parsed.data),
          )
        : await fn(parsed.data);
      revalidate();
      if (spec.after && !(await withScripts()))
        redirect(spec.after(data, parsed.data));
      return { ok: true, data };
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof Refusal) {
        logStep("action.rejected", {
          kind,
          reason: e.options.reason ?? "refused",
        });
        if (e.options.changed) revalidate();
        return {
          ok: false,
          error: e.message,
          ...(e.options.fieldErrors && { fieldErrors: e.options.fieldErrors }),
          values,
        };
      }
      const known = describeError(e);
      if (known && e instanceof Error) {
        logStep("action.rejected", {
          kind,
          reason: reasonOf(e),
          sqlState: sqlState(e.cause),
        });
        return { ok: false, error: known, values };
      }
      const errorId = logUnexpected("action.failed", e, { kind });
      return { ok: false, error: unexpectedMessage(errorId), values };
    }
  };
  Object.defineProperty(action, ONCE, {
    value: typeof spec.once === "string" ? spec.once : spec.once?.name,
  });
  return Object.defineProperty(action, BUILT, { value: kind }) as Action<T>;
}

// No session: sign-in, the pilot form.
export function publicAction<S extends z.ZodType, T>(
  spec: Spec<S, T>,
  fn: (input: z.output<S>) => Promise<T>,
): Action<T> {
  return run("public", spec, async () => fn);
}

type SessionUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

// Signed in, no shop. Signed out, it goes to sign-in (`signIn`, from the form, says where to come
// back to). `before` runs ahead of validation: a step the person is missing comes first.
export function sessionAction<S extends z.ZodType, T>(
  spec: Spec<S, T> & {
    signIn?: (form: FormData) => string;
    before?: (user: SessionUser) => Promise<void>;
  },
  fn: (input: z.output<S>, user: SessionUser) => Promise<T>,
): Action<T> {
  return run("session", spec, async (form) => {
    const user = await currentUser();
    if (!user) redirect(spec.signIn?.(form) ?? "/entrar");
    await spec.before?.(user);
    return (input) => fn(input, user);
  });
}

type ShopSession = Awaited<ReturnType<typeof requireShopSession>>;

// Inside the active shop. The form carries the shop its page shows; a page left open while another
// tab switched shops is refused before anything happens.
export function shopAction<S extends z.ZodType, T>(
  spec: Spec<S, T>,
  fn: (input: z.output<S>, session: ShopSession) => Promise<T>,
): Action<T> {
  return run("shop", spec, async (form) => {
    const session = await requireShopSession();
    if (String(form.get("shopId") ?? "") !== session.ctx.shopId)
      throw new Refusal(STALE_PAGE);
    return (input) => fn(input, session);
  });
}

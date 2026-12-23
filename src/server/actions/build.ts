import "server-only";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { ZodObject, type z } from "zod";
import { currentUser, requireShopSession } from "@/server/auth/session";
import { type OperatorContext, formStore, sqlState } from "@/server/db";
import { adminGate } from "@/server/modules/admin/access";
import { type Who, logStep, logUnexpected } from "@/server/log";
import {
  COULD_NOT_SAVE,
  describeError,
  NO_NUL,
  rowChanged,
  toneOf,
  unexpectedMessage,
} from "@/server/modules/shops/messages";
import type { ActionResult, FieldErrors } from "@/shared/result";
import { RELOAD } from "@/lib/answer";
import { carryAnswer, carryValues } from "./carry";
import { FORM_TOKEN, once, type OnceStore } from "./once";
import { Refusal } from "./refusal";

// The only four ways to build a server action (docs/tenancy.md, "Code boundaries").

type Kind = "public" | "session" | "shop" | "admin";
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
  // Its one-time token's name (docs/forms.md), the inputs that take it, and its own answer to a repeat.
  once?:
    | string
    | {
        name: string;
        when?: (input: z.output<S>) => boolean;
        replay?: (
          input: z.output<S>,
          stored: () => Promise<NoInfer<T>>,
        ) => Promise<NoInfer<T>>;
      };
  onceStore?: () => Promise<OnceStore>;
  // Where a success posted before the page's scripts lands: a 303, so a reload is a GET.
  after?: (data: NoInfer<T>, input: z.output<S>) => string | Promise<string>;
  // Where a failure posted before the page's scripts lands, by its own code; null for one not a Refusal.
  refused?: (refusal: Refusal | null, form: FormData) => string | undefined;
  // The form's page, where any other failure posted before the scripts lands, carried (src/server/actions/carry.ts).
  page?: string | ((form: FormData) => string | null);
  // Its form has «Ver marcas» or the like: before the scripts, the page again with what was typed (docs/forms.md).
  reload?: true;
  // A one-time code: a refusal before the scripts never brings it back.
  keep?: false;
};

type Failure = Extract<ActionResult<never>, { ok: false }>;

// A direct call, a form's action, or useActionState's (previous, form): it infers from the last.
type Action<T> = {
  (form: FormData): Promise<ActionResult<T>>;
  (form: FormData): Promise<void>;
  (previous: ActionResult<T> | null, form: FormData): Promise<ActionResult<T>>;
};

const formOf = (args: unknown[]) =>
  (args[1] ?? args[0]) as FormData | undefined;

// The text fields a person sent, without React's own ($ACTION_…) or the form's token; a line break is one character, as its field counts it.
const sentValues = (form: FormData) =>
  Object.fromEntries(
    [...form]
      .filter(
        (e): e is [string, string] =>
          typeof e[1] === "string" &&
          !e[0].startsWith("$ACTION_") &&
          e[0] !== FORM_TOKEN,
      )
      .map(([name, value]) => [name, value.replace(/\r\n/g, "\n")]),
  );
const onceName = <I>(
  spec: string | { name: string; when?: (input: I) => boolean } | undefined,
  input: I,
) =>
  typeof spec === "string"
    ? spec
    : spec && (spec.when?.(input) ?? true)
      ? spec.name
      : null;
// The page's scripts post an action with this header; a form posted before them has none.
const withScripts = async () => (await headers()).has("next-action");

function run<S extends z.ZodType, T>(
  kind: Kind,
  spec: Spec<S, T>,
  body: (
    form: FormData,
    who: Who,
  ) => Promise<(input: z.output<S>) => Promise<T>>,
): Action<T> {
  const revalidate = () => {
    for (const [path, type] of spec.revalidate ?? [])
      revalidatePath(path, type);
  };
  const action = async (...args: unknown[]): Promise<ActionResult<T>> => {
    const form = formOf(args) ?? new FormData();
    const values = sentValues(form);
    const who: Who = {};
    // Before the scripts a failure goes to the form's page; with them, it answers in place with what was sent.
    const failed = async (
      answer: Failure,
      refusal?: Refusal,
    ): Promise<Failure> => {
      if ((spec.refused || spec.page) && !(await withScripts())) {
        const own = spec.refused?.(refusal ?? null, form);
        const page =
          typeof spec.page === "function" ? spec.page(form) : spec.page;
        const sent = spec.keep === false ? undefined : values;
        const to = own || (page && (await carryAnswer(page, answer, sent)));
        if (to) redirect(to);
      }
      return { ...answer, values };
    };
    try {
      const fn = await body(form, who);
      // No text holds a NUL: the database's takes none, and each field says so itself (F2-G2).
      const nul = Object.keys(values).filter((f) => values[f].includes("\0"));
      if (nul.length) {
        logStep("action.rejected", {
          kind,
          reason: "nul",
          invalid: nul.length,
        });
        return await failed({
          ok: false,
          error: NO_NUL,
          fieldErrors: Object.fromEntries(nul.map((f) => [f, NO_NUL])),
        });
      }
      // «Ver marcas» and the like, before the scripts: the form's page again, with what was typed (docs/forms.md).
      const page =
        typeof spec.page === "function" ? spec.page(form) : spec.page;
      if (spec.reload && form.has(RELOAD) && page && !(await withScripts())) {
        const typed = Object.entries(values).filter(([k]) => k !== RELOAD);
        redirect(await carryValues(page, Object.fromEntries(typed)));
      }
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
        return await failed({
          ok: false,
          error: Object.values(fieldErrors)[0] ?? COULD_NOT_SAVE,
          fieldErrors,
        });
      }
      const name = onceName(spec.once, parsed.data);
      const ownReplay =
        typeof spec.once === "object" ? spec.once.replay : undefined;
      const data = name
        ? await once<T>(
            {
              form: name,
              token: form.get(FORM_TOKEN),
              fields: values,
              store: await (spec.onceStore?.() ?? formStore),
              replay: ownReplay && ((stored) => ownReplay(parsed.data, stored)),
            },
            () => fn(parsed.data),
          )
        : await fn(parsed.data);
      revalidate();
      if (spec.after && !(await withScripts()))
        redirect(await spec.after(data, parsed.data));
      return { ok: true, data };
    } catch (e) {
      // A one-time form of the shop's landed: the browser's copy of its page goes, its token used (docs/forms.md, "One-time tokens").
      if (kind === "shop" && spec.once && isRedirectError(e)) {
        const page =
          typeof spec.page === "function" ? spec.page(form) : spec.page;
        if (page) revalidatePath(page.split("?")[0]);
      }
      unstable_rethrow(e);
      if (e instanceof Refusal) {
        logStep("action.rejected", {
          kind,
          reason: e.options.reason ?? "refused",
        });
        if (e.options.changed || e.options.rowChanged) revalidate();
        return await failed(
          {
            ok: false,
            error: e.message,
            ...(e.options.fieldErrors && {
              fieldErrors: e.options.fieldErrors,
            }),
            ...(e.options.tone && { tone: e.options.tone }),
            ...(e.options.rowChanged && { rowChanged: true as const }),
            ...(e.options.changed && { changed: true as const }),
            ...(e.options.existing && { existing: e.options.existing }),
          },
          e,
        );
      }
      const known = describeError(e);
      if (known && e instanceof Error) {
        logStep("action.rejected", {
          kind,
          reason: reasonOf(e),
          sqlState: sqlState(e.cause),
        });
        // The page still shows a row as it was: it renders again as it is now.
        const changed = rowChanged(e);
        if (changed) revalidate();
        const tone = toneOf(e);
        return await failed({
          ok: false,
          error: known,
          ...(tone && { tone }),
          ...(changed && { rowChanged: true as const }),
        });
      }
      const errorId = logUnexpected("action.failed", e, { kind }, who);
      return await failed({ ok: false, error: unexpectedMessage(errorId) });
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

// Signed in, no shop. `before` runs ahead of validation: a step the person is missing comes first.
export function sessionAction<S extends z.ZodType, T>(
  spec: Spec<S, T> & {
    signIn?: (form: FormData) => string;
    before?: (user: SessionUser, form: FormData) => Promise<void>;
  },
  fn: (input: z.output<S>, user: SessionUser) => Promise<T>,
): Action<T> {
  return run("session", spec, async (form, who) => {
    const user = await currentUser();
    if (!user) redirect(spec.signIn?.(form) ?? "/entrar");
    who.profileId = user.id;
    await spec.before?.(user, form);
    return (input) => fn(input, user);
  });
}

type ShopSession = Awaited<ReturnType<typeof requireShopSession>>;

// Inside the active shop; a page left open while another tab switched shops is refused first.
export function shopAction<S extends z.ZodType, T>(
  spec: Spec<S, T>,
  fn: (input: z.output<S>, session: ShopSession) => Promise<T>,
): Action<T> {
  return run("shop", spec, async (form, who) => {
    const session = await requireShopSession();
    who.profileId = session.ctx.profileId;
    who.shopId = session.ctx.shopId;
    if (String(form.get("shopId") ?? "") !== session.ctx.shopId)
      throw new Refusal(STALE_PAGE, { tone: "warning" });
    return (input) => fn(input, session);
  });
}

type AdminSession = {
  ctx: OperatorContext;
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>;
};

// Administración: a listed admin whose session checked the second factor; the database checks both again.
export function adminAction<S extends z.ZodType, T>(
  spec: Spec<S, T> & { path: string },
  fn: (input: z.output<S>, session: AdminSession) => Promise<T>,
): Action<T> {
  return run("admin", spec, async (_form, who) => {
    const gate = await adminGate(spec.path);
    if (!gate.ok) {
      if (gate.to) redirect(gate.to);
      notFound();
    }
    who.profileId = gate.user.id;
    return (input) => fn(input, gate);
  });
}

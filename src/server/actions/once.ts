import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { cookies } from "next/headers";
import {
  getRedirectError,
  getRedirectStatusCodeFromError,
  getRedirectTypeFromError,
  getURLFromRedirectError,
} from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { logFailure, logStep } from "@/server/log";
import { Refusal } from "./refusal";

// One-time form tokens: the same token and fields run once (docs/forms.md, "One-time tokens").

export const FORM_TOKEN = "formToken";
export const newFormToken = () => randomBytes(32).toString("base64url");
const TOKEN = /^[\w-]{43}$/;

const IN_FLIGHT =
  "Su envío anterior todavía está en camino. Espere unos segundos y vuelva a cargar la página.";

export type Claim =
  | { state: "new" }
  | { state: "pending" }
  | { state: "answered"; sealed: Buffer };
export type OnceStore = {
  claim(key: string): Promise<Claim>;
  answer(key: string, sealed: Buffer): Promise<void>;
  release(key: string): Promise<void>;
};

type CookieJar = Awaited<ReturnType<typeof cookies>>;
// No Date in a kept cookie: an answer is sealed as JSON, so maxAge, never expires.
type CookieOptions = Omit<
  NonNullable<Parameters<CookieJar["set"]>[2]>,
  "expires"
>;
type Kept = { name: string; value: string; options?: CookieOptions };
type Answer = { cookies: Kept[] } & (
  | { kind: "data"; data: unknown }
  | { kind: "refusal"; message: string; options: Refusal["options"] }
  | {
      kind: "redirect";
      url: string;
      type: ReturnType<typeof getRedirectTypeFromError>;
      status: number;
    }
);

const scope = new AsyncLocalStorage<Kept[]>();

/** Sets a cookie that a replayed answer sets again. */
export async function keepCookie(
  name: string,
  value: string,
  options?: CookieOptions,
) {
  (await cookies()).set(name, value, options);
  scope.getStore()?.push({ name, value, options });
}

const rowKey = (token: string, form: string, fields: Record<string, string>) =>
  createHmac("sha256", token)
    .update(
      JSON.stringify([
        form,
        Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)),
      ]),
    )
    .digest("hex");
const sealKey = (token: string) =>
  createHmac("sha256", token).update("mechaboard.form.answer").digest();

function seal(token: string, key: string, answer: Answer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", sealKey(token), iv);
  c.setAAD(Buffer.from(key));
  const body = Buffer.concat([
    c.update(JSON.stringify(answer), "utf8"),
    c.final(),
  ]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

function open(token: string, key: string, sealed: Buffer): Answer {
  const d = createDecipheriv(
    "aes-256-gcm",
    sealKey(token),
    sealed.subarray(0, 12),
  );
  d.setAAD(Buffer.from(key));
  d.setAuthTag(sealed.subarray(12, 28));
  const text = Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
  return JSON.parse(text.toString("utf8")) as Answer;
}

async function answerAgain<T>(answer: Answer): Promise<T> {
  const jar = await cookies();
  for (const c of answer.cookies) jar.set(c.name, c.value, c.options);
  if (answer.kind === "data") return answer.data as T;
  if (answer.kind === "refusal")
    throw new Refusal(answer.message, answer.options);
  throw getRedirectError(answer.url, answer.type, answer.status);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs `run` once per token and fields; what counts as the answer is in docs/forms.md. */
export async function once<T>(
  {
    form,
    token,
    fields,
    store,
    waitMs = 6000,
    replay,
  }: {
    form: string;
    token: unknown;
    fields: Record<string, string>;
    store: OnceStore;
    waitMs?: number;
    // Answers a repeat instead of the first's answer, which `stored` still gives.
    replay?: (stored: () => Promise<T>) => Promise<T>;
  },
  run: () => Promise<T>,
): Promise<T> {
  if (typeof token !== "string" || !TOKEN.test(token)) {
    logStep("form.untokened", { form });
    return run();
  }
  const key = rowKey(token, form, fields);
  const until = Date.now() + waitMs;
  for (;;) {
    const claim = await store.claim(key);
    if (claim.state === "answered") {
      logStep("form.replayed", { form });
      const stored = () => answerAgain<T>(open(token, key, claim.sealed));
      return replay ? replay(stored) : stored();
    }
    if (claim.state === "new") break;
    if (Date.now() >= until) {
      logStep("form.in_flight", { form });
      throw new Refusal(IN_FLIGHT, { reason: "in_flight", tone: "warning" });
    }
    await sleep(150);
  }

  const answer = async (a: Answer) => {
    try {
      await store.answer(key, seal(token, key, a));
    } catch (e) {
      logFailure("form.unanswered", {
        form,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  };
  const kept: Kept[] = [];
  try {
    const data = await scope.run(kept, run);
    await answer({ kind: "data", data, cookies: kept });
    return data;
  } catch (e) {
    if (isRedirectError(e))
      await answer({
        kind: "redirect",
        url: getURLFromRedirectError(e),
        type: getRedirectTypeFromError(e),
        status: getRedirectStatusCodeFromError(e),
        cookies: kept,
      });
    else if (e instanceof Refusal && e.options.changed)
      await answer({
        kind: "refusal",
        message: e.message,
        options: e.options,
        cookies: kept,
      });
    else await store.release(key).catch(() => {});
    throw e;
  }
}

/** A store in memory: the e2e fakes' (one process) and the unit tests'. */
export function memoryStore(rows = new Map<string, Buffer | null>()) {
  return {
    rows: () => rows.entries(),
    claim: async (key: string): Promise<Claim> => {
      if (!rows.has(key)) {
        rows.set(key, null);
        return { state: "new" };
      }
      const sealed = rows.get(key);
      return sealed ? { state: "answered", sealed } : { state: "pending" };
    },
    answer: async (key: string, sealed: Buffer) => {
      rows.set(key, sealed);
    },
    release: async (key: string) => {
      if (rows.get(key) === null) rows.delete(key);
    },
  } satisfies OnceStore & { rows: unknown };
}

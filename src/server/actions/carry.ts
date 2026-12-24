import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { ANSWER_PARAM } from "@/lib/answer";
import { BASE } from "@/lib/form-changes";
import { requestOrigin, SHOP_COOKIE } from "@/server/auth/rules";
import { seal, unseal } from "@/server/auth/sealed";
import { currentUser } from "@/server/auth/session";
import { ReloadLimitError, reloadStore } from "@/server/db";
import type { ActionResult } from "@/shared/result";

// A refusal posted before the page's scripts, carried to the form's page (docs/forms.md, "Before the scripts"): what was sent waits in the reload store.

export const ANSWER_COOKIE = "mechaboard_respuesta";
// A reload's values, sealed in their own store under the address's nonce (F2-H, F2-H2): never in the address or a cookie.
const RELOAD_PARAM = "recarga";
const NONCE = /^[\w-]{22}$/;
// Longer than any field takes: left out, as the field would refuse it; never how the form was drawn (a step's marks as one value).
const VALUE_MAX = 2000;
// In bytes: sealed and in base64, it stays under the store's 48 000 (form_reloads_sealed).
const VALUES_MAX = 32_000;
const SECONDS = 300;
const USE = "form-answer";

type Failure = Extract<ActionResult<unknown>, { ok: false }>;

const carried = z.object({
  n: z.string(),
  w: z.string(),
  // The nonce of what was sent, in the reload store: never in the address or the cookie itself.
  v: z.string().optional(),
  a: z.object({
    error: z.string(),
    fieldErrors: z.record(z.string(), z.string()).optional(),
    tone: z.enum(["warning", "info"]).optional(),
    rowChanged: z.boolean().optional(),
    existing: z
      .object({ field: z.string(), id: z.uuid(), name: z.string().nullable() })
      .optional(),
  }),
});

// Whose answer it is: the person and the shop they are in, so the next person on a shared computer never reads it.
async function holder() {
  const [user, jar] = await Promise.all([currentUser(), cookies()]);
  return `${user?.id ?? ""}:${jar.get(SHOP_COOKIE)?.value ?? ""}`;
}

/** Keeps the answer for that page, sealed, with what was sent when given, and gives the page's address that names it. */
export async function carryAnswer(
  page: string,
  answer: Failure,
  values?: Record<string, string>,
) {
  const n = randomBytes(12).toString("base64url");
  const url = new URL(page, "http://page.invalid");
  const { error, fieldErrors, tone, rowChanged, existing } = answer;
  const a = { error, fieldErrors, tone, rowChanged, existing };
  const w = await holder();
  // A full store keeps the answer alone: the fields come back empty, and the toast says to retype.
  const v =
    values &&
    (await kept(values, w).catch((e: unknown) => {
      if (e instanceof ReloadLimitError) return undefined;
      throw e;
    }));
  // One cookie for every page: a parent page's would hide its child's (the longer path is sent first, the last one read).
  (await cookies()).set(
    ANSWER_COOKIE,
    seal(USE, JSON.stringify({ n, w, a, v })),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: requestOrigin(await headers())?.protocol === "https:",
      path: "/",
      maxAge: SECONDS,
    },
  );
  url.searchParams.delete(RELOAD_PARAM);
  url.searchParams.set(ANSWER_PARAM, n);
  return `${url.pathname}${url.search}${url.hash}`;
}

const reloadKey = (n: string) =>
  createHmac("sha256", n).update("mechaboard.form.reload").digest("hex");
const reloadUse = (n: string) => `form-reload:${n}`;
const sentShape = z.object({
  w: z.string(),
  v: z.record(z.string(), z.string()),
});

/** The page again without the values, when the person's live reloads are full (form_reloads_guard). @internal */
export const RELOADS_FULL =
  "La página volvió sin lo que usted escribió: la recargó muchas veces en pocos minutos. Espere unos minutos y escríbalo de nuevo.";

// What was sent, kept 10 minutes for that person in that shop, under a new nonce; none for someone not signed in, or past the store's size.
async function kept(values: Record<string, string>, w: string) {
  const n = randomBytes(16).toString("base64url");
  const v = Object.fromEntries(
    Object.entries(values).filter(
      ([name, value]) => name.startsWith(BASE) || value.length <= VALUE_MAX,
    ),
  );
  const user = await currentUser();
  const text = JSON.stringify({ w, v });
  if (!user || Buffer.byteLength(text) > VALUES_MAX) return undefined;
  await reloadStore.keep(
    reloadKey(n),
    user.id,
    Buffer.from(seal(reloadUse(n), text)),
  );
  return n;
}

/** «Ver marcas» and the like before the scripts: what was typed, kept 10 minutes for that page and person, and the page's address that names it. */
export async function carryValues(
  page: string,
  values: Record<string, string>,
) {
  let n: string | undefined;
  try {
    n = await kept(values, await holder());
  } catch (e) {
    if (!(e instanceof ReloadLimitError)) throw e;
    return carryAnswer(page, {
      ok: false,
      error: RELOADS_FULL,
      tone: "warning",
    });
  }
  // Nothing kept (not signed in, too long): the page again with nothing typed, as before.
  n ??= randomBytes(16).toString("base64url");
  const url = new URL(page, "http://page.invalid");
  url.searchParams.delete(ANSWER_PARAM);
  url.searchParams.set(RELOAD_PARAM, n);
  return `${url.pathname}${url.search}${url.hash}`;
}

// The values its nonce names, for the person who sent them; none once gone (10 minutes) or for anyone else. Only reads: a GET never writes.
async function reloaded(n: string) {
  const user = await currentUser();
  if (!user) return null;
  const sealed = await reloadStore.read(reloadKey(n), user.id);
  if (!sealed) return null;
  try {
    const kept = sentShape.parse(
      JSON.parse(unseal(reloadUse(n), sealed.toString("utf8"))),
    );
    return kept.w === (await holder()) ? kept.v : null;
  } catch {
    return null;
  }
}

/** The answer carried to this page, when its address names it: the form's first state. */
export async function carriedAnswer(
  params: Partial<Record<string, string | string[]>>,
): Promise<ActionResult<never> | null> {
  const r = params[RELOAD_PARAM];
  if (typeof r === "string" && NONCE.test(r)) {
    const values = await reloaded(r);
    if (values) return { ok: false, error: "", values, reloaded: true };
  }
  const n = params[ANSWER_PARAM];
  const sealedAnswer = (await cookies()).get(ANSWER_COOKIE)?.value;
  if (typeof n !== "string" || !sealedAnswer) return null;
  try {
    const c = carried.parse(JSON.parse(unseal(USE, sealedAnswer)));
    if (c.n !== n || c.w !== (await holder())) return null;
    const { error, fieldErrors, tone, rowChanged, existing } = c.a;
    const values = c.v && NONCE.test(c.v) ? await reloaded(c.v) : null;
    return {
      ok: false,
      error,
      ...(values && { values }),
      ...(fieldErrors && { fieldErrors }),
      ...(tone && { tone }),
      ...(rowChanged && { rowChanged }),
      ...(existing && { existing }),
      carried: true,
    };
  } catch {
    return null;
  }
}

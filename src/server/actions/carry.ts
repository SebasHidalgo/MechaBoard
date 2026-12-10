import "server-only";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { ANSWER_PARAM } from "@/lib/answer";
import { requestOrigin } from "@/server/auth/rules";
import { seal, unseal } from "@/server/auth/sealed";
import type { ActionResult } from "@/shared/result";

// A refusal posted before the page's scripts, carried to the form's page (docs/forms.md, "Before the scripts"): never what was typed.

export const ANSWER_COOKIE = "mechaboard_respuesta";
const SECONDS = 300;
const USE = "form-answer";

type Failure = Extract<ActionResult<unknown>, { ok: false }>;

const carried = z.object({
  n: z.string(),
  a: z.object({
    error: z.string(),
    fieldErrors: z.record(z.string(), z.string()).optional(),
    tone: z.enum(["warning", "info"]).optional(),
    existing: z
      .object({ field: z.string(), id: z.uuid(), name: z.string().nullable() })
      .optional(),
  }),
});

/** Keeps the answer for that page, sealed, and gives the page's address that names it. */
export async function carryAnswer(page: string, answer: Failure) {
  const n = randomBytes(12).toString("base64url");
  const url = new URL(page, "http://page.invalid");
  const { error, fieldErrors, tone, existing } = answer;
  const a = { error, fieldErrors, tone, existing };
  (await cookies()).set(ANSWER_COOKIE, seal(USE, JSON.stringify({ n, a })), {
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(await headers())?.protocol === "https:",
    path: url.pathname,
    maxAge: SECONDS,
  });
  url.searchParams.set(ANSWER_PARAM, n);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The answer carried to this page, when its address names it: the form's first state. */
export async function carriedAnswer(
  params: Partial<Record<string, string | string[]>>,
): Promise<ActionResult<never> | null> {
  const n = params[ANSWER_PARAM];
  const kept = (await cookies()).get(ANSWER_COOKIE)?.value;
  if (typeof n !== "string" || !kept) return null;
  try {
    const c = carried.parse(JSON.parse(unseal(USE, kept)));
    if (c.n !== n) return null;
    const { error, fieldErrors, tone, existing } = c.a;
    return {
      ok: false,
      error,
      ...(fieldErrors && { fieldErrors }),
      ...(tone && { tone }),
      ...(existing && { existing }),
      carried: true,
    };
  } catch {
    return null;
  }
}

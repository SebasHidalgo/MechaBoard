import "server-only";
import { randomInt } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { failureTags } from "@/lib/monitoring";
import { scrub } from "@/lib/scrub";
import { dbFacts } from "@/server/db/errors";

// One JSON line per step; never personal data (emails, phones, names, tokens, codes, raw IPs).
type Detail = Record<string, string | number | boolean | undefined>;
type Level = "info" | "warn" | "error";

// On Vercel, the region the function ran in: the Logs tab's own "Region" is the request's edge.
function emit(level: Level, event: string, detail: Record<string, unknown>) {
  const region = process.env.VERCEL_REGION;
  console[level](
    JSON.stringify({ event, level, ...detail, ...(region && { region }) }),
  );
}

export function logStep(event: string, detail: Detail = {}) {
  emit("info", event, detail);
}

// Something that should have worked and did not.
export function logFailure(event: string, detail: Detail = {}) {
  emit("error", event, detail);
  Sentry.captureMessage(event, {
    level: "error",
    tags: { event },
    extra: detail,
  });
}

// Any thrown value as text; a circular object or a bigint must not break the error handler.
function asText(e: unknown) {
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e) ?? String(e);
  } catch {
    return typeof e === "bigint" ? `${e}n` : Object.prototype.toString.call(e);
  }
}
const frames = (stack: string | undefined) =>
  (stack ?? "")
    .split("\n")
    .filter((l) => /^\s+at /.test(l))
    .slice(0, 12)
    .join("\n");

// An error as the logs keep it, without personal data; a database error only by its facts.
function describeFailure(e: unknown, depth = 0): unknown {
  if (depth > 3) return "…";
  if (!(e instanceof Error)) return scrub(asText(e));
  const db = dbFacts(e);
  if (db)
    return {
      name: e.name,
      ...db,
      ...(depth === 0 && { stack: scrub(frames(e.stack)) }),
    };
  const code = (e as { code?: unknown }).code;
  return {
    name: e.name,
    message: scrub(e.message),
    ...(typeof code === "string" && { code }),
    ...(depth === 0 && {
      stack: scrub(e.stack?.split("\n").slice(0, 12).join("\n") ?? ""),
    }),
    ...(e.cause !== undefined && {
      cause: describeFailure(e.cause, depth + 1),
    }),
  };
}

// No 0/O or 1/I: read aloud or typed back from a screenshot, it stays one code.
const ID_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** The shape of an error id, for a page that receives one in its address. */
export const ERROR_ID = /^[A-HJ-NP-Z2-9]{6}$/;
const newErrorId = () =>
  Array.from(
    { length: 6 },
    () => ID_LETTERS[randomInt(ID_LETTERS.length)],
  ).join("");

// Who was acting, by id only: Sentry keeps the person as their profile id and the shop as a tag.
export type Who = { profileId?: string; shopId?: string };

/** Logs an unexpected failure at the error level; returns the id the person can quote. */
export function logUnexpected(
  event: string,
  e: unknown,
  detail: Detail = {},
  who: Who = {},
) {
  const errorId = newErrorId();
  const described = describeFailure(e);
  emit("error", event, {
    ...detail,
    errorId,
    ...(typeof described === "object" ? described : { message: described }),
  });
  Sentry.captureException(e, {
    tags: {
      error_id: errorId,
      event,
      ...failureTags(e),
      ...(who.shopId && { shop: who.shopId }),
    },
    ...(who.profileId && { user: { id: who.profileId } }),
    extra: detail,
  });
  return errorId;
}

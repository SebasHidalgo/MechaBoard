import "server-only";
import { randomInt } from "node:crypto";
import { dbFacts } from "@/server/db/errors";

// One JSON line per step, for the server terminal (pnpm start) and Vercel's logs. Each level goes
// out through its own console method, which is how Vercel files it: info, warning or error.
// Never personal data: no emails, phones, names, tokens, codes or raw IPs; ids only.
type Detail = Record<string, string | number | boolean | undefined>;
type Level = "info" | "warn" | "error";

function emit(level: Level, event: string, detail: Record<string, unknown>) {
  console[level](JSON.stringify({ event, level, ...detail }));
}

export function logStep(event: string, detail: Detail = {}) {
  emit("info", event, detail);
}

// Something that should have worked and did not.
export function logFailure(event: string, detail: Detail = {}) {
  emit("error", event, detail);
}

// Error text can carry what a person typed or what the database held: it is scrubbed before it
// is written. Ids (UUIDs) stay; they are how a line is traced.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERSONAL: [RegExp, string | ((m: string) => string)][] = [
  [/[^\s@<>()[\]"'`,;:=]+@[^\s@<>()[\]"'`,;:=]+\.[a-z]{2,}/gi, "<email>"],
  [/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g, "<ip>"],
  [/(?<![\w:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{1,4}(?![\w:])/gi, "<ip>"],
  [/(?<![\w-])(?:\+?506[ -]?)?\d{4}[ -]?\d{4}(?![\w-])/g, "<phone>"],
  [/(?<![\w.:/-])\d{6}(?![\w.:/-])/g, "<code>"],
  [/[\w-]{32,}/g, (m) => (UUID.test(m) ? m : "<token>")],
];
function scrub(text: string) {
  return PERSONAL.reduce<string>(
    (t, [pattern, to]) =>
      t.replace(pattern, typeof to === "string" ? () => to : to),
    text,
  );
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

// An error as the logs keep it: what it is, where it came from, and why, without personal data.
// A database error keeps only its codes, constraint and table, and its stack's frames.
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

/** Logs an unexpected failure at the error level; returns the id the person can quote. */
export function logUnexpected(event: string, e: unknown, detail: Detail = {}) {
  const errorId = newErrorId();
  const described = describeFailure(e);
  emit("error", event, {
    ...detail,
    errorId,
    ...(typeof described === "object" ? described : { message: described }),
  });
  return errorId;
}

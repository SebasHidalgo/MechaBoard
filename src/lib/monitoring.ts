import type { ErrorEvent } from "@sentry/nextjs";
import { scrub } from "./scrub";

// Sentry, errors only, for the server and the browser alike (docs/deploy.md §11).

/** Where the browser sends its error reports: the app's own relay, src/app/senal/errores. */
export const SENTRY_TUNNEL = "/senal/errores";

/** Sentry's environment: production or preview on Vercel, with a DSN; anywhere else it stays off. */
export function sentryEnvironment(
  dsn: string | undefined,
  env: string | undefined,
) {
  return dsn && (env === "production" || env === "preview") ? env : null;
}

// How Prisma's pg adapter reports any TLS failure (docs/deploy.md §5, "When Supabase rotates its root").
type Reported = {
  meta?: { driverAdapterError?: { cause?: { kind?: unknown } } };
  cause?: unknown;
};

/** Tags for a failure worth its own alert: the database's TLS failing anywhere in its causes. */
export function failureTags(e: unknown): Record<string, string> {
  for (let c = e, depth = 0; c && depth < 6; depth++) {
    const kind = (c as Reported).meta?.driverAdapterError?.cause?.kind;
    if (kind === "TlsConnectionError") return { failure: "db.tls" };
    c = (c as Reported).cause;
  }
  return {};
}

// The codes a person quotes and the ids an event is found by: kept as they are.
const KEPT_TAGS = new Set(["error_id", "digest", "event", "shop", "failure"]);

const deepScrub = (value: unknown, depth = 0): unknown => {
  if (typeof value === "string") return scrub(value);
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => deepScrub(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, deepScrub(v, depth + 1)]),
  );
};

// A page's address, as a frame's file too (an inline script): without its query or fragment.
const address = (url: string) => scrub(url.split(/[?#]/)[0]);

/** What an event may carry: no request data but its path, the person as an id, every text scrubbed. */
function scrubEvent(event: ErrorEvent): ErrorEvent | null {
  const { request, user } = event;
  const out: ErrorEvent = { ...event };
  delete out.request;
  delete out.user;
  delete out.breadcrumbs;
  delete out.server_name;
  out.message &&= scrub(out.message);
  if (out.logentry)
    out.logentry = deepScrub(out.logentry) as ErrorEvent["logentry"];
  if (out.transaction) out.transaction = scrub(out.transaction);
  if (out.exception?.values)
    out.exception = {
      ...out.exception,
      values: out.exception.values.map((v) => ({
        ...v,
        ...(v.value !== undefined && { value: scrub(v.value) }),
        ...(v.stacktrace?.frames && {
          stacktrace: {
            ...v.stacktrace,
            frames: v.stacktrace.frames.map((f) => ({
              ...f,
              ...(f.filename !== undefined && {
                filename: address(f.filename),
              }),
              ...(f.abs_path !== undefined && {
                abs_path: address(f.abs_path),
              }),
            })),
          },
        }),
      })),
    };
  if (out.extra) out.extra = deepScrub(out.extra) as ErrorEvent["extra"];
  if (out.contexts)
    out.contexts = Object.fromEntries(
      Object.entries(out.contexts).map(([k, v]) => [
        k,
        k === "trace" ? v : deepScrub(v),
      ]),
    ) as ErrorEvent["contexts"];
  if (out.tags)
    out.tags = Object.fromEntries(
      Object.entries(out.tags).map(([k, v]) => [
        k,
        KEPT_TAGS.has(k) || typeof v !== "string" ? v : scrub(v),
      ]),
    );
  if (request?.url) out.request = { url: address(request.url) };
  if (user?.id !== undefined) out.user = { id: String(user.id) };
  return out;
}

// Release health, which is not an error.
const SESSIONS = new Set(["BrowserSession", "ProcessSession"]);

/** Sentry's options on both sides: errors only, and none of the request or the person collected. */
export const SENTRY_OPTIONS = {
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    stackFrameVariables: false,
    frameContextLines: 0,
    queues: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
  },
  maxBreadcrumbs: 0,
  beforeBreadcrumb: () => null,
  beforeSend: (event: ErrorEvent) => scrubEvent(event),
  // Errors only: no sessions (release health), no counts of dropped events, no trace headers on requests.
  integrations: <I extends { name: string }>(defaults: I[]) =>
    defaults.filter((i) => !SESSIONS.has(i.name)),
  sendClientReports: false,
  tracePropagationTargets: [],
};

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { SENTRY_OPTIONS, sentryEnvironment } from "@/lib/monitoring";
import { dbFacts } from "@/server/db/errors";

type Env = Record<string, string | undefined>;

/** Starts Sentry for the server and the proxy; false (and nothing sent) without a DSN or off Vercel. */
export function startSentry(
  env: Env = process.env,
  transport?: Sentry.NodeOptions["transport"],
) {
  const dsn = env.NEXT_PUBLIC_SENTRY_DSN;
  const environment = sentryEnvironment(dsn, env.VERCEL_ENV);
  if (!environment) return false;
  Sentry.init({
    dsn,
    environment,
    ...SENTRY_OPTIONS,
    beforeSend: (event, hint) =>
      SENTRY_OPTIONS.beforeSend(withoutDbText(event, hint)),
    // Next's own Http integration, without a session per request served.
    integrations: (defaults) => [
      ...SENTRY_OPTIONS.integrations(defaults).filter((i) => i.name !== "Http"),
      Sentry.httpIntegration({
        disableIncomingRequestSpans: true,
        sessions: false,
        breadcrumbs: false,
        tracePropagation: false,
      }),
    ],
    ...(transport && { transport }),
  });
  return true;
}

// As in the logs: a database error by its facts, never its message, which holds the failing row's values.
function withoutDbText(
  event: Sentry.ErrorEvent,
  hint: Sentry.EventHint,
): Sentry.ErrorEvent {
  const facts = new Map<string, string>();
  let c = hint.originalException;
  for (let depth = 0; c instanceof Error && depth < 6; depth++) {
    const db = dbFacts(c);
    if (db) facts.set(c.message, `database error ${JSON.stringify(db)}`);
    c = c.cause;
  }
  const values = event.exception?.values;
  if (!facts.size || !values) return event;
  return {
    ...event,
    exception: {
      ...event.exception,
      values: values.map((v) =>
        v.value !== undefined && facts.has(v.value)
          ? { ...v, value: facts.get(v.value) }
          : v,
      ),
    },
  };
}

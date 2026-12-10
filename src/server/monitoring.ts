import "server-only";
import * as Sentry from "@sentry/nextjs";
import { SENTRY_OPTIONS, sentryEnvironment } from "@/lib/monitoring";
import { dbFacts } from "@/server/db/errors";

type Env = Record<string, string | undefined>;
type Monitor = {
  slug: string;
  config: NonNullable<Parameters<typeof Sentry.withMonitor>[2]>;
};

/** The retention job's Sentry Crons monitor, created by its first check-in (docs/deploy.md §2.14). */
export const RETENTION_MONITOR = {
  slug: "pilot-retention",
  config: {
    // vercel.json's schedule, in UTC like Vercel's (tests/unit/retention-route.test.ts keeps them equal).
    schedule: { type: "crontab", value: "0 9 * * *" },
    timezone: "UTC",
    // Hobby fires anywhere within the hour: missed only once the hour, and a slow start, are over.
    checkinMargin: 70,
    maxRuntime: 5,
    failureIssueThreshold: 1,
    recoveryThreshold: 1,
  },
} as const satisfies Monitor;

/** Runs a scheduled job; on production it checks in (in progress, then ok or error) and sends that first. */
export async function checkedIn<T>(
  monitor: Monitor,
  run: () => Promise<T>,
  env: Env = process.env,
): Promise<T> {
  if (env.VERCEL_ENV !== "production") return run();
  try {
    return await Sentry.withMonitor(monitor.slug, run, monitor.config);
  } finally {
    // A function may freeze once it answers: the check-ins leave before the answer does.
    await Sentry.flush(2000);
  }
}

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

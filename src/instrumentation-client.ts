import * as Sentry from "@sentry/nextjs";
import {
  browserAnalytics,
  countsVisits,
  waitsForPerson,
} from "@/lib/analytics-browser";
import {
  SENTRY_OPTIONS,
  SENTRY_TUNNEL,
  sentryEnvironment,
} from "@/lib/monitoring";

// Errors only, on Vercel with a DSN: no replay, no tracing (next.config.ts leaves them out of the bundle).
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
const environment = sentryEnvironment(dsn, process.env.NEXT_PUBLIC_VERCEL_ENV);
// Through the app, so Sentry never sees the person's address (src/app/senal/errores).
if (environment)
  Sentry.init({ dsn, environment, ...SENTRY_OPTIONS, tunnel: SENTRY_TUNNEL });

// Page views from the first one, in production only (src/lib/analytics.ts); the shop's pages start it as the person; a customer's receipt never.
if (countsVisits(location.pathname) && !waitsForPerson(location.pathname))
  void browserAnalytics();

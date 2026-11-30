import * as Sentry from "@sentry/nextjs";
import { browserAnalytics } from "@/lib/analytics-browser";
import { SENTRY_OPTIONS, sentryEnvironment } from "@/lib/monitoring";

// Errors only, on Vercel with a DSN: no replay, no tracing (next.config.ts leaves them out of the bundle).
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
const environment = sentryEnvironment(dsn, process.env.NEXT_PUBLIC_VERCEL_ENV);
if (environment) Sentry.init({ dsn, environment, ...SENTRY_OPTIONS });

// Page views from the first one: PostHog starts here, in production only (src/lib/analytics.ts).
void browserAnalytics();

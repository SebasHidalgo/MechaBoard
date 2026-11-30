import * as Sentry from "@sentry/nextjs";
import { SENTRY_OPTIONS, sentryEnvironment } from "@/lib/monitoring";

// Errors only, on Vercel with a DSN: no replay, no tracing (next.config.ts leaves them out of the bundle).
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
const environment = sentryEnvironment(dsn, process.env.NEXT_PUBLIC_VERCEL_ENV);
if (environment) Sentry.init({ dsn, environment, ...SENTRY_OPTIONS });

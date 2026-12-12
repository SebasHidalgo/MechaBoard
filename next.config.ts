import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { appEnv, assertLocalStack } from "./src/lib/env.mjs";
import { onVercel } from "./tools/env/files.mjs";

// Every `next dev`, `next build` and `next start` stops here with the list of missing or malformed
// variables, instead of pages failing later (docs/deploy.md §3).
appEnv();

const nextConfig: NextConfig = {
  // pnpm auth:e2e builds into its own folder, so it never replaces the build pnpm start serves.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  // Builds start cold: a restored Turbopack cache served stale Tailwind CSS (docs/deploy.md §5.10).
  experimental: { turbopackFileSystemCacheForBuild: false },
  // The team page moved into Ajustes (F1-E4); old links and bookmarks follow it (308).
  async redirects() {
    return [
      {
        source: "/app/equipo/:rest*",
        destination: "/app/ajustes/equipo/:rest*",
        permanent: true,
      },
      // A new shop opens only with an invitation (F1-K): the page for people without a shop says how.
      {
        source: "/crear-taller",
        destination: "/sin-taller",
        permanent: false,
      },
      // An unknown plate's owner is chosen in its vehicle's form now (F2-F2): an address left open still lands there.
      {
        source: "/app/recibir/nuevo",
        destination: "/app/recibir/nuevo/vehiculo",
        permanent: false,
      },
      {
        source: "/app/recibir/nuevo/cliente",
        destination: "/app/recibir/nuevo/vehiculo?nuevo=1",
        permanent: false,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// On this machine the app runs on the local stack only: `next dev` always, a build and its server
// unless Vercel runs them. `next typegen` reaches nothing and reads it as a build.
function config(phase: string): NextConfig {
  const typegen = process.argv.includes("typegen");
  if (phase === PHASE_DEVELOPMENT_SERVER || (!onVercel() && !typegen))
    assertLocalStack(
      process.env,
      phase === PHASE_DEVELOPMENT_SERVER
        ? "pnpm dev"
        : "A build or server on this machine",
    );
  return nextConfig;
}

// Source maps go to Sentry only with SENTRY_AUTH_TOKEN (Vercel), and none stays public (docs/deploy.md §2.10).
export default withSentryConfig(config, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !onVercel(),
  telemetry: false,
  sourcemaps: { deleteSourcemapsAfterUpload: true },
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeTracing: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
});

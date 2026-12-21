import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { appEnv, assertLocalStack } from "./src/lib/env.mjs";
import { onVercel } from "./tools/env/files.mjs";

// Every `next dev`, `next build` and `next start` stops here with the list of missing or malformed
// variables, instead of pages failing later (docs/deploy.md §3).
appEnv();

// A reception's id in an old address.
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const nextConfig: NextConfig = {
  // pnpm auth:e2e builds into its own folder, so it never replaces the build pnpm start serves.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  // Builds start cold: a restored Turbopack cache served stale Tailwind CSS (docs/deploy.md §5.10).
  experimental: { turbopackFileSystemCacheForBuild: false },
  // A customer's link (F2-J): never indexed, its address never sent to another site (same-origin: its «Acepto» keeps its Origin, F2-J3), nothing kept by a cache.
  async headers() {
    return [
      {
        source: "/r/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
  // A pilot send's answer, drawn with the landing on request so it shows with JavaScript off (F2-J2); `/` itself stays prerendered.
  async rewrites() {
    return {
      beforeFiles: ["enviado", "piloto", "campos"].map((key) => ({
        source: "/",
        has: [{ type: "query" as const, key }],
        destination: "/respuesta",
      })),
      afterFiles: [],
      fallback: [],
    };
  },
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
      // Recibir is one page (F2-F4): an address of its old pages, left open or on another phone, lands where it was.
      ...["vehiculo", "cliente", "reporte", "kilometraje"].flatMap(
        (slug, i) => [
          {
            source: `/app/recibir/:id(${UUID})/${slug}/conflicto`,
            destination: `/app/recibir?recepcion=:id&paso=${i + 1}&conflicto=1`,
            permanent: false,
          },
          {
            source: `/app/recibir/:id(${UUID})/${slug}`,
            destination: `/app/recibir?recepcion=:id&paso=${i + 1}`,
            permanent: false,
          },
        ],
      ),
      {
        source: `/app/recibir/:id(${UUID})`,
        destination: "/app/recibir?recepcion=:id",
        permanent: false,
      },
      {
        source: "/app/recibir/nuevo/cliente",
        destination: "/app/recibir?agregar=1&nuevo=1",
        permanent: false,
      },
      ...["/app/recibir/nuevo", "/app/recibir/nuevo/vehiculo"].map(
        (source) => ({
          source,
          destination: "/app/recibir?agregar=1",
          permanent: false,
        }),
      ),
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

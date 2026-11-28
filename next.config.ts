import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { appEnv, assertLocalStack } from "./src/lib/env.mjs";

// Every `next dev`, `next build` and `next start` stops here with the list of missing or malformed
// variables, instead of pages failing later (docs/environment.md).
appEnv();

const nextConfig: NextConfig = {
  // pnpm auth:e2e builds into its own folder, so it never replaces the build pnpm start serves.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  // The team page moved into Ajustes (F1-E4); old links and bookmarks follow it (308).
  async redirects() {
    return [
      {
        source: "/app/equipo/:rest*",
        destination: "/app/ajustes/equipo/:rest*",
        permanent: true,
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
// unless Vercel runs them (VERCEL_ENV). `next typegen` reaches nothing and reads it as a build.
export default function config(phase: string): NextConfig {
  const typegen = process.argv.includes("typegen");
  if (
    phase === PHASE_DEVELOPMENT_SERVER ||
    (!process.env.VERCEL_ENV && !typegen)
  )
    assertLocalStack(
      process.env,
      phase === PHASE_DEVELOPMENT_SERVER
        ? "pnpm dev"
        : "A build or server on this machine",
    );
  return nextConfig;
}

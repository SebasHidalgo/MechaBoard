import type { NextConfig } from "next";
import { appEnv } from "./src/lib/env.mjs";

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

export default nextConfig;

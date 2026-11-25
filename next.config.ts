import type { NextConfig } from "next";
import { appEnv } from "./src/lib/env.mjs";

// Every `next dev`, `next build` and `next start` stops here with the list of missing or malformed
// variables, instead of pages failing later (docs/environment.md).
appEnv();

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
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

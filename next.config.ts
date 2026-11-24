import type { NextConfig } from "next";

// The e2e test hook must never reach a production deploy.
if (
  process.env.NEXT_PUBLIC_BRAKE_TEST === "1" &&
  process.env.VERCEL_ENV === "production"
)
  throw new Error(
    "NEXT_PUBLIC_BRAKE_TEST=1 is not allowed when VERCEL_ENV=production.",
  );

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

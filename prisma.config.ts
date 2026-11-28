import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";
import { assertLocalOrConfirmedHosted } from "./src/lib/env.mjs";

// Prisma 7 reads no .env file by itself; local secrets live in .env.local.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Any command that can reach a database (migrate, db, studio, pull) takes the local stack only, or
// the hosted database pnpm db:deploy:hosted named. generate (every install, Vercel's too), validate,
// format and version connect to nothing.
const OFFLINE = new Set(["generate", "validate", "format", "version", "help"]);
const command = process.argv.slice(2).find((a) => !a.startsWith("-"));
if (command && !OFFLINE.has(command))
  assertLocalOrConfirmedHosted(
    {
      DIRECT_URL: process.env.DIRECT_URL,
      HOSTED_DEPLOY_REF: process.env.HOSTED_DEPLOY_REF,
    },
    `prisma ${command}`,
  );

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Migrations use the session connection; the app uses the pooled DATABASE_URL.
  datasource: { url: process.env.DIRECT_URL ?? "" },
});

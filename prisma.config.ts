import { defineConfig } from "prisma/config";
import { prismaUrl } from "./src/lib/db-tls.mjs";
import { assertDatabaseTarget } from "./src/lib/env.mjs";
import { envFile } from "./tools/env/files.mjs";

// Prisma 7 reads no .env file by itself: .env.local fills in what this process was not given.
const given = {
  DIRECT_URL: process.env.DIRECT_URL,
  HOSTED_DEPLOY_REF: process.env.HOSTED_DEPLOY_REF,
};
const local = envFile(".env.local");
for (const [k, v] of Object.entries(local)) process.env[k] ??= v;

// Every command but these, which connect to nothing, takes the local stack or the database pnpm db:deploy:hosted named.
const OFFLINE = new Set(["generate", "validate", "format", "version", "help"]);
const argv = process.argv.slice(2);
const command = argv.find((a) => !a.startsWith("-"));
if (command && !OFFLINE.has(command))
  assertDatabaseTarget(
    { processEnv: given, fileEnv: local, argv },
    `prisma ${command}`,
  );

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Migrations use the session connection, over verified TLS off this machine; the app uses DATABASE_URL.
  datasource: { url: prismaUrl(process.env.DIRECT_URL) ?? "" },
});

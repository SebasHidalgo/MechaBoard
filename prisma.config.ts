import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 reads no .env file by itself; local secrets live in .env.local.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Migrations use the session connection; the app uses the pooled DATABASE_URL.
  datasource: { url: process.env.DIRECT_URL ?? "" },
});

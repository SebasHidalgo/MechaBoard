import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// One Prisma client per process (dev hot reload keeps it on globalThis). Only tenant.ts and identity.ts use it (eslint.config.mjs).
const g = globalThis as unknown as { prisma?: PrismaClient };
export function baseClient() {
  g.prisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  return g.prisma;
}

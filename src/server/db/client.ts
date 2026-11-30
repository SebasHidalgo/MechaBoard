import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// The app's one connection, as mechaboard_runtime (DATABASE_URL), which holds nothing itself: every
// query runs in a context that switches to its role (withShop, withSelf, savePilotRequest;
// docs/tenancy.md, "Contexts"). One client per process (dev hot reload keeps it on globalThis). Only
// tenant.ts, identity.ts and pilot.ts use it (eslint.config.mjs); nothing in src builds another
// (tests/unit/connections.test.ts).
const g = globalThis as unknown as { prisma?: PrismaClient };
export function baseClient() {
  g.prisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  return g.prisma;
}

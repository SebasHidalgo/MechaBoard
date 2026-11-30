import "server-only";
import type { PeerCertificate } from "node:tls";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { pgSettings } from "@/lib/db-tls.mjs";
import { logFailure, logStep } from "@/server/log";

// The app's one connection, as mechaboard_runtime (DATABASE_URL), which holds nothing itself: every
// query runs in a context that switches to its role (withShop, withSelf, savePilotRequest;
// docs/tenancy.md, "Contexts"). One client per process (dev hot reload keeps it on globalThis). Only
// tenant.ts, identity.ts, pilot.ts and forms.ts use it (eslint.config.mjs); nothing in src builds another
// (tests/unit/connections.test.ts).
const g = globalThis as unknown as { prisma?: PrismaClient };
// The first verified TLS connection, once per process: how a deployment shows it is encrypted.
let told = false;
const onVerified = (host: string, cert: PeerCertificate) => {
  if (told) return;
  told = true;
  logStep("db.tls", { host, issuer: String(cert.issuer?.CN ?? "") });
};
const baseClient = () =>
  (g.prisma ??= new PrismaClient({
    adapter: new PrismaPg(
      pgSettings(process.env.DATABASE_URL ?? "", { onVerified }),
    ),
  }));

// The connection is not mechaboard_runtime's, or could read past RLS (a superuser, BYPASSRLS, or the
// tables' owner): DATABASE_URL names the wrong role. Nothing runs on it. The role's own rights are
// db:check-rls's (no inheritance, no switch but its contexts').
class UnsafeConnectionError extends Error {
  name = "UnsafeConnectionError";
}

async function check(client: PrismaClient) {
  const [r] = await client.$queryRaw<
    { who: string; bypass: boolean; owns: boolean }[]
  >`
    SELECT r.rolname AS who, r.rolsuper OR r.rolbypassrls AS bypass,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relowner = r.oid) AS owns
    FROM pg_roles r WHERE r.rolname = current_user`;
  if (r.who !== "mechaboard_runtime" || r.bypass || r.owns) {
    logFailure("db.unsafe_connection", {
      role: r.who,
      bypass: r.bypass,
      owns: r.owns,
    });
    throw new UnsafeConnectionError(
      "DATABASE_URL can read past RLS: it must log in as mechaboard_runtime",
    );
  }
}

// The client, checked once per process on Vercel (production and previews) before its first query:
// on a connection that could read past RLS, every access is refused, and the logs say why once.
// A check that could not run (the database did not answer) is tried again on the next access.
let checked: Promise<void> | undefined;
export async function checkedClient() {
  const client = baseClient();
  const env = process.env.VERCEL_ENV;
  if (env !== "production" && env !== "preview") return client;
  checked ??= check(client).catch((e: unknown) => {
    if (!(e instanceof UnsafeConnectionError)) checked = undefined;
    throw e;
  });
  await checked;
  return client;
}

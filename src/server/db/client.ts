import "server-only";
import type { PeerCertificate } from "node:tls";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { pgSettings } from "@/lib/db-tls.mjs";
import { logFailure, logStep } from "@/server/log";

// The app's one connection, as mechaboard_runtime, one per process (docs/tenancy.md, "Contexts").
const g = globalThis as unknown as { prisma?: PrismaClient };
// The first verified TLS connection, once per process: how a deployment shows it is encrypted.
let told = false;
const onVerified = (host: string, cert: PeerCertificate) => {
  if (told) return;
  told = true;
  logStep("db.tls", { host, issuer: String(cert.issuer?.CN ?? "") });
};
type Tx = Awaited<
  ReturnType<Awaited<ReturnType<PrismaPg["connect"]>>["startTransaction"]>
>;
// A transaction holds one pg client, which pg 9 lets run one query at a time: each waits its turn.
function inTurn(tx: Tx): Tx {
  let last: Promise<unknown> = Promise.resolve();
  const turn = <R>(run: () => Promise<R>) => {
    const next = last.then(run);
    last = next.catch(() => {});
    return next;
  };
  const query = tx.queryRaw.bind(tx);
  const execute = tx.executeRaw.bind(tx);
  tx.queryRaw = (q) => turn(() => query(q));
  tx.executeRaw = (q) => turn(() => execute(q));
  return tx;
}
// Prisma 7 loads a query's relations at once, on the transaction's one client (F2-J2, docs/tenancy.md).
class InTurnPg extends PrismaPg {
  async connect() {
    const adapter = await super.connect();
    const start = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (level) => inTurn(await start(level));
    return adapter;
  }
}
const baseClient = () =>
  (g.prisma ??= new PrismaClient({
    adapter: new InTurnPg(
      pgSettings(process.env.DATABASE_URL ?? "", { onVerified }),
    ),
  }));

// DATABASE_URL names the wrong role; mechaboard_runtime's own rights are db:check-rls's to check.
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

// Checked once per process on Vercel (docs/tenancy.md, "Contexts"); an unanswered check runs again.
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

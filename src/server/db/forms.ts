import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// One-time tokens' store, as app_form: per call, one short transaction on one row (docs/forms.md).
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

async function withFormKey<T>(key: string, fn: (tx: Tx) => Promise<T>) {
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.form_key', ${key}, true), set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_form', true)`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}

type Claim =
  | { state: "new" }
  | { state: "pending" }
  | { state: "answered"; sealed: Buffer };

// A reload's values, as app_form for one key and one person: a read runs read-only, so a GET never writes (docs/forms.md).
async function withReload<T>(
  key: string,
  person: string,
  readOnly: boolean,
  fn: (tx: Tx) => Promise<T>,
) {
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        if (readOnly) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT set_config('app.form_key', ${key}, true), set_config('app.form_person', ${person}, true), set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_form', true)`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}

export const reloadStore = {
  // The database holds the person's limit (MB035) and the ten minutes.
  keep: (key: string, person: string, sealed: Buffer) =>
    withReload(key, person, false, async (tx) => {
      await tx.$executeRaw`INSERT INTO form_reloads (key, person, sealed) VALUES (${key}, ${person}::uuid, ${sealed})`;
    }),
  read: (key: string, person: string) =>
    withReload(key, person, true, async (tx) => {
      const [row] = await tx.$queryRaw<{ sealed: Uint8Array }[]>`
        SELECT sealed FROM form_reloads WHERE key = ${key}`;
      return row ? Buffer.from(row.sealed) : null;
    }),
};

export const formStore = {
  // A second claim of a key waits on the first's insert, then finds its row: one of them is new.
  claim: (key: string) =>
    withFormKey(key, async (tx): Promise<Claim> => {
      await tx.$executeRaw`DELETE FROM form_submissions WHERE key = ${key} AND expires_at <= now()`;
      const made = await tx.$queryRaw<unknown[]>`
        INSERT INTO form_submissions (key) VALUES (${key}) ON CONFLICT (key) DO NOTHING RETURNING 1`;
      if (made.length) return { state: "new" };
      const [row] = await tx.$queryRaw<{ answer: Uint8Array | null }[]>`
        SELECT answer FROM form_submissions WHERE key = ${key}`;
      return row?.answer
        ? { state: "answered", sealed: Buffer.from(row.answer) }
        : { state: "pending" };
    }),
  answer: (key: string, sealed: Buffer) =>
    withFormKey(key, async (tx) => {
      await tx.$executeRaw`UPDATE form_submissions SET answer = ${sealed} WHERE key = ${key} AND answer IS NULL`;
    }),
  release: (key: string) =>
    withFormKey(key, async (tx) => {
      await tx.$executeRaw`DELETE FROM form_submissions WHERE key = ${key} AND answer IS NULL`;
    }),
};

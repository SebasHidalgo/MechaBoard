import "server-only";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// The platform's admin, as app_operator: the database checks the list and the second factor (docs/tenancy.md, "The platform operator").

type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
const context = z.object({
  profileId: z.uuid(),
  // The session's assurance level from Auth's claims, as it is: app.is_admin() wants aal2.
  aal: z.enum(["aal1", "aal2"]).nullable(),
});
export type OperatorContext = z.infer<typeof context>;

export async function withOperator<T>(
  ctx: OperatorContext,
  fn: (tx: Tx) => Promise<T>,
  { snapshot = false }: { snapshot?: boolean } = {},
): Promise<T> {
  const { profileId, aal } = context.parse(ctx);
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        if (snapshot) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT set_config('app.profile_id', ${profileId}, true), set_config('app.aal', ${aal ?? ""}, true), set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_operator', true)`;
        return fn(tx);
      },
      {
        isolationLevel: snapshot
          ? Prisma.TransactionIsolationLevel.RepeatableRead
          : Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}

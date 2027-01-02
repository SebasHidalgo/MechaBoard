import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";
import { ROLES, type Role } from "@/shared/permissions";

// Isolation twice over: RLS as app_user, and shopId injected into every query (docs/tenancy.md).

/** @internal */
export class TenantError extends Error {
  name = "TenantError"; // A query the code should never make: a bug, not the person's access.
}
// The person's access changed since the page was loaded: removed from the shop, or another role.
export class NotMemberError extends Error {
  name = "NotMemberError";
}
export class RoleChangedError extends Error {
  name = "RoleChangedError";
}
// Every way in hands back the app's error for a database refusal (errors.ts).
const rethrowMapped = (e: unknown): never => {
  throw mapDbError(e);
};

const contextSchema = z.object({
  profileId: z.uuid(),
  shopId: z.uuid(),
  role: z.enum(ROLES),
});
export type ShopContext = z.infer<typeof contextSchema>;

const store = new AsyncLocalStorage<{ shopId: string }>();

// Shop-scoped models and the column that names their shop. New shop-owned models are added here.
type ShopModel =
  | "Shop"
  | "Membership"
  | "Invitation"
  | "InvitationEmail"
  | "MembershipEvent"
  | "Customer"
  | "Vehicle"
  | "VehicleOwner"
  | "CustomerEvent"
  | "CustomerIdCheck"
  | "CustomerRetention"
  | "Reception"
  | "ReceptionConflict"
  | "ReceptionCorrection"
  | "ReceptionEstimate"
  | "ReceptionEvidence"
  | "ReceptionPhoto"
  | "ReceptionLink"
  | "LinkCode"
  | "LinkSession"
  | "ShopCounter"
  | "WorkOrder"
  | "WorkOrderEvent";
const SHOP_COLUMN: Record<string, string> = {
  Shop: "id",
  Membership: "shopId",
  Invitation: "shopId",
  InvitationEmail: "shopId",
  MembershipEvent: "shopId",
  Customer: "shopId",
  Vehicle: "shopId",
  VehicleOwner: "shopId",
  CustomerEvent: "shopId",
  CustomerIdCheck: "shopId",
  CustomerRetention: "shopId",
  Reception: "shopId",
  ShopCounter: "shopId",
  ReceptionConflict: "shopId",
  ReceptionCorrection: "shopId",
  ReceptionEstimate: "shopId",
  ReceptionEvidence: "shopId",
  ReceptionPhoto: "shopId",
  ReceptionLink: "shopId",
  LinkCode: "shopId",
  LinkSession: "shopId",
  WorkOrder: "shopId",
  WorkOrderEvent: "shopId",
} satisfies Record<ShopModel, string>;

type Args = Record<string, unknown> & {
  where?: Record<string, unknown>;
  data?: Record<string, unknown> | Record<string, unknown>[];
  create?: Record<string, unknown>;
  update?: Record<string, unknown>;
};

function own(
  row: Record<string, unknown> | undefined,
  col: string,
  shopId: string,
) {
  if (!row) return row;
  if (row[col] !== undefined && row[col] !== shopId)
    throw new TenantError("That row belongs to another shop");
  if (col === "shopId" && "shop" in row)
    throw new TenantError("Set shopId through the context, not a relation");
  return row;
}

function scope(
  model: string,
  operation: string,
  args: Args,
  shopId: string,
): Args {
  const col = SHOP_COLUMN[model];
  const a: Args = { ...args };
  if (model === "Shop" && /^(create|delete|upsert)/.test(operation))
    throw new TenantError(
      "Shops are created and deleted outside a shop context",
    );
  switch (operation) {
    case "create":
      a.data = {
        ...own(a.data as Record<string, unknown>, col, shopId),
        [col]: shopId,
      };
      return a;
    case "createMany":
    case "createManyAndReturn": {
      const rows = Array.isArray(a.data) ? a.data : [a.data!];
      a.data = rows.map((r) => ({ ...own(r, col, shopId), [col]: shopId }));
      return a;
    }
    case "upsert":
      own(a.where, col, shopId);
      own(a.update, col, shopId);
      a.where = { ...a.where, [col]: shopId };
      a.create = { ...own(a.create, col, shopId), [col]: shopId };
      return a;
    // Unique lookups keep their unique shape: the shop column is added next to the unique key.
    case "findUnique":
    case "findUniqueOrThrow":
    case "update":
    case "delete":
      own(a.where, col, shopId);
      if (operation === "update")
        own(a.data as Record<string, unknown>, col, shopId);
      a.where = { ...a.where, [col]: shopId };
      return a;
    default:
      if (/^update/.test(operation))
        own(a.data as Record<string, unknown>, col, shopId);
      a.where = { AND: [a.where ?? {}, { [col]: shopId }] };
      return a;
  }
}

// Inside withShop: every shop-scoped query gets the shop injected; none runs without a context.
const tenantGuard = Prisma.defineExtension({
  name: "tenant-guard",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!(model in SHOP_COLUMN)) return query(args);
        const ctx = store.getStore();
        if (!ctx)
          throw new TenantError(
            `${model}.${operation} needs a shop context (withShop)`,
          );
        return query(scope(model, operation, args as Args, ctx.shopId));
      },
    },
  },
});

// Not cached on globalThis: after a dev reload the guard must read this module's store.
let tenantClient: ReturnType<typeof makeTenant> | undefined;
const makeTenant = (client: Awaited<ReturnType<typeof checkedClient>>) =>
  client.$extends(tenantGuard);
const guarded = async () =>
  (tenantClient ??= makeTenant(await checkedClient()));

// The acting member as the database knows them on this request, not as the browser says.
type ActingMember = { id: string; profileId: string; role: Role };

// The only way to shop data (docs/tenancy.md); fn checks permissions with the role read right here.
export async function withShop<T>(
  ctx: ShopContext,
  fn: (db: Prisma.TransactionClient, me: ActingMember) => Promise<T>,
  { snapshot = false }: { snapshot?: boolean } = {},
): Promise<T> {
  const c = contextSchema.parse(ctx);
  const client = await guarded();
  return store
    .run({ shopId: c.shopId }, () =>
      client.$transaction(
        async (tx) => {
          if (snapshot) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
          // All SET LOCAL; the role last: set_config('role') is SET LOCAL ROLE, with its check.
          await tx.$executeRaw`SELECT set_config('app.shop_id', ${c.shopId}, true), set_config('app.profile_id', ${c.profileId}, true), set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_user', true)`;
          const m = await tx.membership.findFirst({
            where: { profileId: c.profileId },
            select: { id: true, profileId: true, role: true },
          });
          if (!m) throw new NotMemberError("Not a member of this shop");
          if (m.role !== c.role)
            throw new RoleChangedError(
              "The role does not match the membership",
            );
          return fn(tx as Prisma.TransactionClient, m);
        },
        // Pinned, not the connection's default: the guards and the row locks are built for it.
        {
          isolationLevel: snapshot
            ? Prisma.TransactionIsolationLevel.RepeatableRead
            : Prisma.TransactionIsolationLevel.ReadCommitted,
        },
      ),
    )
    .catch(rethrowMapped);
}

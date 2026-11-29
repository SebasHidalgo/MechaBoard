import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { baseClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";
import { ROLES, type Role } from "@/shared/permissions";

// Isolation, twice over: every shop-scoped query runs as app_user under RLS with the shop's id in
// app.shop_id, and this layer also injects shopId into every query and refuses one without a context.

// A guard refused a query the code should never make: a bug, not the person's access.
/** @internal */
export class TenantError extends Error {
  name = "TenantError";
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
  "Shop" | "Membership" | "Invitation" | "InvitationEmail" | "MembershipEvent";
/** @internal */
export const SHOP_COLUMN: Record<string, string> = {
  Shop: "id",
  Membership: "shopId",
  Invitation: "shopId",
  InvitationEmail: "shopId",
  MembershipEvent: "shopId",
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

// Relations from other models into shop-scoped ones; tests/unit/tenant-relations.test.ts keeps it
// in step with the schema. Extensions never see nested operations, so these are refused by name.
/** @internal */
export const TENANT_RELATIONS: Record<string, readonly string[]> = {
  Profile: ["memberships"],
};

// `_count: true` expands to every list relation, so it counts as touching them; deleting the model
// cascades into its memberships.
function touchesTenant(
  model: string,
  operation: string,
  args: unknown,
): boolean {
  const names = TENANT_RELATIONS[model];
  if (!names) return false;
  if (/^delete/.test(operation)) return true;
  const walk = (v: unknown): boolean =>
    !!v &&
    typeof v === "object" &&
    Object.entries(v).some(
      ([k, inner]) =>
        names.includes(k) || (k === "_count" && inner === true) || walk(inner),
    );
  return walk(args);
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

// The system client runs as the owner (no RLS), so it never reaches shop data, with or without a
// context: not the shop-scoped models, and not their relations nested in any other query.
const systemGuard = Prisma.defineExtension({
  name: "system-guard",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (model in SHOP_COLUMN || touchesTenant(model, operation, args))
          throw new TenantError(
            `${model}.${operation} touches shop data: use withShop`,
          );
        return query(args);
      },
    },
  },
});

// Not cached on globalThis: after a dev reload the guards must read this module's store.
let tenantClient: ReturnType<typeof makeTenant> | undefined;
let systemClient: ReturnType<typeof makeSystem> | undefined;
const makeTenant = () => baseClient().$extends(tenantGuard);
const makeSystem = () => baseClient().$extends(systemGuard);
const guarded = () => (tenantClient ??= makeTenant());

// The client under an advisory lock: the models that are not a shop's, and nothing else. Raw SQL
// and transactions are not on it, at runtime or on its type: the guard cannot scope them.
/** @internal */
export type LockedDb = Pick<
  PrismaClient,
  Uncapitalize<Exclude<Prisma.ModelName, ShopModel>>
>;
const system = () => (systemClient ??= makeSystem());
// Shop models are refused by the guard when queried; the client's own $ members, here.
const closed = (client: object) =>
  new Proxy(client, {
    get: (target, key) => {
      if (typeof key === "string" && key.startsWith("$") && key in target)
        throw new TenantError(
          `${key} is not available under the advisory lock`,
        );
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as LockedDb;

// Serialises everything that takes the same key (a transaction-scoped advisory lock, which works
// through Supavisor's transaction mode), then runs fn on the closed client in that transaction.
// The same timeouts as withShop's: a lock held past them fails with BusyError.
export function withAdvisoryLock<T>(
  key: string,
  fn: (db: LockedDb) => Promise<T>,
): Promise<T> {
  return system()
    .$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true)`;
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS l`;
      return fn(closed(tx));
    })
    .catch(rethrowMapped);
}

// The acting member as the database knows them on this request, not as the browser says.
type ActingMember = { id: string; profileId: string; role: Role };

// The only way to shop data: validates the context, checks it against the membership, then runs fn in
// one transaction as app_user with app.shop_id / app.profile_id set (all local to the transaction).
// fn gets the membership read here, so permission checks use the role of this very moment.
// `snapshot`: reads only, all from one snapshot (REPEATABLE READ, READ ONLY), for reads that must agree.
export async function withShop<T>(
  ctx: ShopContext,
  fn: (db: Prisma.TransactionClient, me: ActingMember) => Promise<T>,
  { snapshot = false }: { snapshot?: boolean } = {},
): Promise<T> {
  const c = contextSchema.parse(ctx);
  return store
    .run({ shopId: c.shopId }, () =>
      guarded().$transaction(
        async (tx) => {
          if (snapshot) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
          // set_config(…, true) is SET LOCAL: every setting ends with the transaction.
          await tx.$executeRaw`SELECT set_config('app.shop_id', ${c.shopId}, true), set_config('app.profile_id', ${c.profileId}, true), set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true)`;
          await tx.$executeRaw`SET LOCAL ROLE app_user`;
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

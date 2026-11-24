import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { baseClient } from "./client";
import { ROLES } from "./permissions";

// Isolation, twice over: every shop-scoped query runs as app_user under RLS with the shop's id in
// app.shop_id, and this layer also injects shopId into every query and refuses one without a context.

export class TenantError extends Error {
  name = "TenantError";
}

const contextSchema = z.object({
  profileId: z.uuid(),
  shopId: z.uuid(),
  role: z.enum(ROLES),
});
export type ShopContext = z.infer<typeof contextSchema>;

const store = new AsyncLocalStorage<{ shopId: string }>();

// Shop-scoped models and the column that names their shop. New shop-owned models are added here.
const SHOP_COLUMN: Record<string, string> = {
  Shop: "id",
  Membership: "shopId",
};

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

const guard = Prisma.defineExtension({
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

const g = globalThis as unknown as { guarded?: ReturnType<typeof makeGuarded> };
const makeGuarded = () => baseClient().$extends(guard);
const guarded = () => (g.guarded ??= makeGuarded());

// The client for everything that is not shop data (pilot requests, and sign-in lookups in F1-B).
// Shop-scoped models are not on its type, and refused at runtime without a context.
export type SystemDb = Omit<PrismaClient, "shop" | "membership">;
export const systemDb = new Proxy({} as SystemDb, {
  get: (_, key) => Reflect.get(guarded(), key),
});

// The only way to shop data: validates the context, checks it against the membership, then runs fn in
// one transaction as app_user with app.shop_id / app.profile_id set (all local to the transaction).
export async function withShop<T>(
  ctx: ShopContext,
  fn: (db: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const c = contextSchema.parse(ctx);
  return store.run({ shopId: c.shopId }, () =>
    guarded().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.shop_id', ${c.shopId}, true), set_config('app.profile_id', ${c.profileId}, true)`;
      await tx.$executeRaw`SET LOCAL ROLE app_user`;
      const m = await tx.membership.findFirst({
        where: { profileId: c.profileId },
        select: { role: true },
      });
      if (!m) throw new TenantError("Not a member of this shop");
      if (m.role !== c.role)
        throw new TenantError("The role does not match the membership");
      return fn(tx as Prisma.TransactionClient);
    }),
  );
}

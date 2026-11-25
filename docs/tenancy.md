# Tenancy

One shared database. Every row a shop owns carries `shop_id`. Isolation holds in three layers, so it holds even if one of them is forgotten.

## The layers

1. **Data layer** (`src/server/db`). `withShop(ctx, fn)` is the only way to reach shop data.
   - It validates the context `{ profileId, shopId, role }` with Zod and checks it against the membership.
   - It runs `fn` in one transaction that sets `app.shop_id` and `app.profile_id` with `set_config(..., true)` and switches to `app_user` with `SET LOCAL ROLE`. Everything is transaction-local, which works through Supabase's transaction pooler (verified on port 6543, including 30 concurrent transactions).
   - A Prisma client extension injects `shopId` into every query on a shop-scoped model (`SHOP_COLUMN` in `tenant.ts`), and refuses one without a context.
   - `systemDb`, for everything else, has no shop-scoped models on its type.
2. **Postgres RLS.** Prisma connects as the table owner, which bypasses RLS; `app_user` does not.
   - `app_user` has no login, no BYPASSRLS and only the grants the app needs.
   - Each shop-owned table has a policy `shop_id = app.shop_id()`.
   - Without a context, `app_user` sees nothing.
3. **Tests** (`tests/db`, `pnpm db:test`). They run against a local Postgres 17 (Docker, or CI's service), never the Supabase project, and act as shop A against shop B, both through the data layer and through raw SQL as `app_user`.

## Adding a shop-owned table

1. Add a `shopId` column (`shop_id`, indexed) and enable RLS in the migration.
2. Add the model to `SHOP_COLUMN` in `src/server/db/tenant.ts`.
3. Add `app_user` grants (only the needed verbs) and a `FOR ALL TO app_user` policy in `prisma/sql/bootstrap.sql`.
4. Extend `tests/db/isolation.test.ts`.

## Roles

`owner`, `admin`, `reception`, `mechanic` (UI: dueño, administrador, recepción, mecánico). What each can do lives in one map, `src/server/db/permissions.ts`, which the server checks before every action.

Rules decided by Guillermo (implemented in F1-C; until then `admin` can still change any role):

- Owners manage everyone.
- Admins manage only reception and mechanics.
- Nobody raises their own role.
- A shop always keeps at least one owner.
- An owner hands the shop over by naming another owner, then stepping down.
- Making someone an owner counts toward their limit of 3 owned shops (checked across shops, like shop creation).
- How a role reads is the person's choice, in their profile (F1-D): Dueño or Dueña, Administrador or Administradora, Mecánico or Mecánica; Recepción stays the same. Never inferred from the name. Guillermo's decision.

## The platform operator

Guillermo, who runs Llave, is not a shop role and has no "see everything" shortcut.

- A later panel (F6) shows platform data and usage counts, not shop data.
- A shop's data is reachable only through support access the shop's owner grants: limited in time and logged.
- The operator's account requires two-factor authentication.

## Outside a shop context

Sign-in and onboarding run before any shop context exists. They use the narrow functions in `src/server/db/identity.ts` (a person's own memberships and name, creating a profile, creating a shop with its owner under the limit of 3 owned shops, enforced in the same transaction with the profile row locked), never `systemDb` relations into shop data.

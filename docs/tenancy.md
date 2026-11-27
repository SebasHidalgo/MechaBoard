# Tenancy

One shared database. Every row a shop owns carries `shop_id`. Isolation holds in three layers, so it holds even if one of them is forgotten.

## The layers

1. **Data layer** (`src/server/db`). `withShop(ctx, fn)` is the only way to reach shop data.
   - It validates the context `{ profileId, shopId, role }` with Zod and checks it against the membership.
   - It runs `fn` in one transaction that sets `app.shop_id` and `app.profile_id` with `set_config(..., true)` and switches to `app_user` with `SET LOCAL ROLE`. Everything is transaction-local, which works through Supabase's transaction pooler (verified on port 6543, including 30 concurrent transactions).
   - A Prisma client extension injects `shopId` into every query on a shop-scoped model (`SHOP_COLUMN` in `tenant.ts`), and refuses one without a context.
   - Outside a shop, `withAdvisoryLock(key, fn)` (the pilot form's quota) runs `fn` under a transaction-scoped advisory lock with a closed client: only the models that are not a shop's, no raw SQL and no transactions, on its type and at runtime. Sign-in and onboarding use `identity.ts` (below). R4 brings the closed set of contexts.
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

`owner`, `admin`, `reception`, `mechanic` (UI: dueño, administrador, recepción, mecánico). What each can do lives in one map, `src/shared/permissions.ts` (`can(actor, attempt)`), which the interface mirrors and the server checks before every action. Role labels and the role-change text are in `src/shared/roles.ts`.

Rules decided by Guillermo:

- Owners manage everyone.
- Admins manage only reception and mechanics.
- Nobody raises their own role.
- A shop always keeps at least one owner.
- An owner hands the shop over by naming another owner, then stepping down.
- Making someone an owner counts toward their limit of 3 owned shops (checked across shops, like shop creation).
- Owners and admins edit the shop's details (name, canton, phone); reception and mechanics read them.
- How a role reads is the person's choice, in their profile (later): Dueño or Dueña, Administrador or Administradora, Mecánico or Mecánica; Recepción stays the same. Never inferred from the name. Guillermo's decision.

Enforced in three layers, so a bug in one cannot break them:

1. **Interface** (`/app/ajustes` and its team page `/app/ajustes/equipo`, `/invitacion/[token]`, `/app/perfil`): shows only what the map allows (`can()` decides each section, role option and button). Ajustes is in every role's nav: the shop's details (editable by owners and admins, read-only for the rest), the team card (owners and admins) and the delicate zone (hand-over for owners, leaving for everyone). The old `/app/equipo` redirects there (308). The team page and its actions call `assertCan` again on the server through the module functions; the invitation page runs outside a shop context, so its guard is the signed-in person plus the token (`acceptInvitation` locks the row and re-checks it). Not security on its own: a hidden button protects nothing.
2. **Server** (`src/server/modules/shops/members.ts`, and `admin.ts` for the shop's details): one function per action (invite, revoke an invitation, change a role, remove a member, leave, hand over, edit the shop). Each runs inside `withShop`, which hands it the acting membership read from the database on this request; the map is checked with that role, never with the browser's, and the change happens in the same transaction. A demoted or removed person is refused on their next request.
3. **Database** (`prisma/sql/bootstrap.sql`, section 7): `app.memberships_guard` and `app.invitations_guard` run on every write as the caller. When the caller is `app_user` (the app, inside `withShop`) they apply the same `app.manages()` rule as the map; the invariants hold for every caller: a shop keeps an owner, an admin never creates, changes or removes an owner or admin membership, nobody raises their own role, and nobody owns more than `app.max_owned_shops()` shops. The trigger locks the shop row first, so two owners stepping down at once cannot leave the shop without one; the owned-shop count locks the person's profile row. `app.shops_guard` refuses a change to the shop's details from any other role inside the app and records each one (`shop.updated`, with the fields it touched) in the trail. `pnpm db:check-rls` fails if a trigger is missing or disabled.

Nothing external runs inside `withShop`: no email, no HTTP call, no wait on anything but the database. Its transaction holds row locks (the shop row, for membership changes) until it commits, and a commit can still fail after an outside effect has happened. Write what the outside call needs, commit, then call out, and record the result in a second, short transaction.

`tests/db/roles.test.ts` generates every combination of acting role, action, target role and new role from the map (160) and runs them all twice: through the server functions, as a forged request would, and through raw SQL as `app_user`, to prove the database refuses on its own.

## Invitations

An invitation is a link the owner shares by WhatsApp, or an email bound to one address. `invitations` holds the shop, the role, who invited, when it expires (7 days), and when it was accepted or revoked; only a SHA-256 hash of the token is stored, and the token is returned once, when the invitation is created. Inviting and revoking follow the same rules as changing a role (an admin only for reception and mechanics), at the server and in the database. Accepting (`acceptInvitation` in `src/server/modules/invitations/accept.ts`) runs outside any shop context, because the person is not a member yet: it locks the invitation row, checks it is open, that the person is not already in the shop, and creates the membership in the same transaction; the trigger holds the owned-shop limit and refuses an accepted, revoked or expired invitation on its own (`invitation_unusable`). The invitation's fields are immutable after creation except the acceptance and revocation marks and the token hash a resend replaces.

By email, the invitation stores the lower-cased address and only an account signed in with it may accept. An address that belongs to a member of the shop is refused before anything is created or sent: members are found by `profiles.email`, which follows the account's verified address on every sign-in, with the code or with Google (`recordSignIn` in `src/server/modules/people/profile.ts`); profiles from before that column were filled from Supabase Auth by a migration that does nothing where there is no `auth` schema (the test database). `inviteMember` and `resendInvitation` take the shop row first (so the pending check and the hourly limit see a concurrent invitation) and write the invitation with one `invitation_emails` row, `pending`, holding the hash of the link it carries; the transaction commits. Only then `deliverInvitationEmail` sends the email, outside any transaction, and records the answer in a second short one: `sent` (and only then the trail's "envió el correo") or `failed`, which the pending list shows as "No se pudo enviar" with "Reintentar" (a resend). The hourly limit counts `sent` and `pending` emails, not `failed` ones. A link a resend replaced is recognised by that hash and says so. The `invitation_emails_log` trigger records each send and refuses a row whose invitation belongs to another shop (foreign keys skip row security).

## The audit trail

`membership_events` records every membership change, every invitation (created, accepted, revoked), every invitation email that went out (`invitation.emailed`) and every change to the shop's details (`shop.updated`): who (`actor_id`), what (`action`, `from_role`, `to_role`), to whom (`subject_id`), when. The triggers `memberships_log`, `invitations_log`, `invitation_emails_log` and `shops_guard` write it on the same path as the writes, so no code path skips it; `app_user` has only `SELECT` on the table, and only owners see rows (policy `membership_events_owner`). It holds ids, no names: `listMembershipEvents` resolves names through `profiles`, so a person who left the shop reads as unknown.

## The platform operator

Guillermo, who runs MechaBoard, is not a shop role and has no "see everything" shortcut.

- A later panel (F6) shows platform data and usage counts, not shop data.
- A shop's data is reachable only through support access the shop's owner grants: limited in time and logged.
- The operator's account requires two-factor authentication.

## Outside a shop context

Sign-in and onboarding run before any shop context exists. `src/server/db/identity.ts` holds their data access only (a person's own memberships and profile, an invitation by its hash, and one transaction with named operations); the rules live in `src/server/modules` (`people/profile.ts`, `shops/create.ts` with the limit of 3 owned shops enforced in the same transaction with the profile row locked, `invitations/accept.ts`).

## Code boundaries

Enforced by tools, not by memory (`eslint.config.mjs`; `tests/unit/boundaries.test.ts` proves each rule catches its violation). Import patterns check `@/` imports; a rule that resolves paths applies the same boundaries to relative and dynamic imports:

- Every file under `src/server` starts with `import "server-only"`: a client bundle that reaches it fails the build.
- `src/shared` holds what both sides need (the permission map, role labels and text, action results). It never imports from `@/server`, and neither do `src/lib`, `src/components` or `src/features`.
- A `"use client"` file never imports from `src/server`, not even a type.
- `@/server/db/client` (the owner connection) only from `tenant.ts` and `identity.ts`.
- `withShop` and `withAdvisoryLock` only from `src/server/modules`; `identity.ts` only from the modules and `src/server/auth`.
- Pages, actions and routes (`src/app`) import nothing from `@/server/db`: they read and write through module functions.
- Every export of a `"use server"` file is made by `publicAction`, `sessionAction` or `shopAction` (`src/server/actions/build.ts`; `tests/unit/actions.test.ts` checks it). Each validates its form with Zod, answers an `ActionResult` (`src/shared/result.ts`) and never throws except Next's redirect and notFound. A shop action needs the page's `shopId` and refuses a page of another shop.
- A form takes its answer one way: `<form action>` gets the dispatch of `useActionState(action, null)`, so the browser posts it before the page's scripts arrive. Its fields are uncontrolled and named as the schema's keys. A failed answer carries `fieldErrors` (shown next to each field) and `values`, the text fields as sent, which the fields take as `defaultValue`: React empties a form after its action, and the refusal fills it again. A field React must remount to take new defaults (a `<select>`) is keyed by them. `tests/unit/forms.test.ts` fails on any `<form>` without an `action`. Without scripts a form saves, but a refusal comes back as a fresh form: Next 16 puts the answer in the page's data, not its HTML, so the error and the refill appear once the scripts run.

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
   - Each shop-owned table has a policy `shop_id = app.shop_id()`, and its RLS is forced, so it holds for the table's owner too unless that role bypasses RLS (Supabase's `postgres` does, so the owner connection keeps working).
   - Without a context, `app_user` sees nothing.
3. **Tests** (`tests/db`, `pnpm db:test`). They run against a local Postgres 17 (Docker, or CI's service), never the Supabase project, and act as shop A against shop B, both through the data layer and through raw SQL as `app_user`.

## Adding a shop-owned table

1. Add a `shopId` column (`shop_id`, indexed) and enable RLS in the migration.
2. Add the model to `SHOP_COLUMN` in `src/server/db/tenant.ts`.
3. Add `app_user` grants (only the needed verbs) and a `FOR ALL TO app_user` policy in `prisma/sql/bootstrap.sql` (the bootstrap forces RLS on every table with a `shop_id` by itself).
4. Add its entry to `SHOP_TABLES` in `tests/db/isolation.test.ts`: the guardian there lists the tables with a `shop_id` from the database and fails until each has one.
5. Run `pnpm db:test -u` and commit the changed files in `tests/db/rules/`.

## The database's safety net

- `prisma/sql/bootstrap.sql` runs in one transaction (`BEGIN` … `COMMIT`): a statement that fails leaves nothing of the run applied, whether Prisma runs it (the deploy) or anything else (`psql -f`, the SQL editor, which would otherwise apply it statement by statement). `tests/db/bootstrap.test.ts` makes a statement fail on purpose.
- `pnpm db:check-rls`, the deploy's last step (`tools/db/rls-rules.mjs`, every rule tested in `tests/db/check-rls.test.ts`), fails when `app_user` is missing, can log in, is a superuser, bypasses RLS, can create roles or databases, or owns any table; when a table in `public` has RLS off; when a table with a `shop_id` has RLS not forced or no policy for `app_user`; when `anon` or `authenticated` hold any privilege in `public`; when a guard trigger is missing or disabled, or `app_user` can write the trail; and when a function in `app` (or a `SECURITY DEFINER` one in `public`) does not pin its `search_path`.
- Every function in `app` runs with `search_path = ''` and names everything with its schema. Five are `SECURITY DEFINER`, each because `app_user` must not hold what it needs: `assert_owner_limit` counts a person's owner memberships across every shop and locks their profile row; `memberships_log`, `invitations_log` and `invitation_emails_log` write `membership_events`, which `app_user` only reads; `shops_guard` writes the trail too (`shop.updated`).
- `tests/db/rules.test.ts` reads the policies, the grants (schemas, tables, columns, sequences, functions), the triggers and each function's security, `search_path`, volatility and owner from the migrated test database's catalogs and compares them with `tests/db/rules/*.txt`. A change to any of them changes a file, so it shows in the same commit's review; the files hold definitions only, never data.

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
3. **Database** (`prisma/sql/bootstrap.sql`, section 7): `app.memberships_guard` and `app.invitations_guard` run on every write as the caller. When the caller is `app_user` (the app, inside `withShop`) they apply the same `app.manages()` rule as the map; the invariants hold for every caller: a shop keeps an owner, an admin never creates, changes or removes an owner or admin membership, nobody raises their own role, and nobody owns more than `app.max_owned_shops()` shops. The trigger locks the shop row first, so two owners stepping down at once cannot leave the shop without one; the owned-shop count locks the person's profile row. `app.shops_guard` refuses a change to the shop's details from any other role inside the app and records each one (`shop.updated`, with the fields it touched) in the trail. `pnpm db:check-rls` fails if a trigger is missing or disabled (see "The database's safety net").

Nothing external runs inside `withShop`: no email, no HTTP call, no wait on anything but the database. Its transaction holds row locks (the shop row, for membership changes) until it commits, and a commit can still fail after an outside effect has happened. Write what the outside call needs, commit, then call out, and record the result in a second, short transaction.

`tests/db/roles.test.ts` generates every combination of acting role, action, target role and new role from the map (160) and runs them all twice: through the server functions, as a forged request would, and through raw SQL as `app_user`, to prove the database refuses on its own.

## Refusal codes

Every refusal the triggers raise has its own SQLSTATE in class `MB` (`prisma/sql/bootstrap.sql`). The message text stays as it was; the app reads only the code. `mapDbError` (`src/server/db/errors.ts`) is the one place a database error is read: `withShop`, `withAdvisoryLock` and `identityTransaction` hand every error through it, so a module never sees Prisma's. It reads the code where Prisma 7 with the pg adapter keeps it (`meta.driverAdapterError.cause.originalCode`). `tests/unit/error-text.test.ts` fails if any other file tests, compares or branches on an error's `.message`, or decides anything by matching what the person reads (copy).

| Code    | Raised as                    | Meaning                                                                          | The app's error                  |
| ------- | ---------------------------- | -------------------------------------------------------------------------------- | -------------------------------- |
| `MB001` | `last_owner`                 | The change would leave the shop without an owner                                 | `LastOwnerError`                 |
| `MB002` | `self_raise`                 | A member raising their own role                                                  | `ForbiddenError`                 |
| `MB003` | `role_not_allowed`           | Managing a member, or inviting or revoking for a role, the actor does not manage | `ForbiddenError`                 |
| `MB004` | `owned_shop_limit`           | The person would own more than `app.max_owned_shops()` shops                     | `ShopLimitError`                 |
| `MB005` | `shop_edit_not_allowed`      | Editing the shop's details without being an owner or admin                       | `ForbiddenError`                 |
| `MB006` | `membership_immutable`       | Moving a membership to another shop or person                                    | none: a bug, logged as a failure |
| `MB007` | `invitation_immutable`       | Changing an invitation's fixed fields                                            | none: a bug, logged as a failure |
| `MB008` | `invitation_unusable`        | Accepting a revoked, used or expired invitation                                  | `InvitationError("expired")`     |
| `MB009` | `invitation_email_shop`      | An invitation email row naming another shop's invitation                         | none: a bug, logged as a failure |
| `MB010` | `invitation_email_immutable` | An email row not starting pending, or changing after sent or failed              | none: a bug, logged as a failure |

Accepting checks the link under its row lock before the trigger sees it, so `MB008` there means the database's clock found it expired. The Prisma codes the app relies on are a unique violation on `memberships_profile_id_shop_id_key` (two links for the same person and shop accepted at once), which becomes `InvitationError("already_member")`, and a foreign-key violation on `memberships_shop_id_fkey` (the shop deleted while the person was accepting), which becomes `InvitationError("shop_gone")`.

`withShop` refuses a context that no longer holds with its own error: `NotMemberError` (the person left or was removed) or `RoleChangedError` (their role changed since the page loaded), each with its own message (`src/server/modules/shops/messages.ts`). `TenantError` is left for the guards (a query without a context, shop data through the system client, raw SQL under the advisory lock): a bug, never the person's access.

## Invitations

An invitation is a link the owner shares by WhatsApp, or an email bound to one address. `invitations` holds the shop, the role, who invited, when it expires (7 days), and when it was accepted or revoked; only a SHA-256 hash of the token is stored, and the token is returned once, when the invitation is created. Inviting and revoking follow the same rules as changing a role (an admin only for reception and mechanics), at the server and in the database. Accepting (`acceptInvitation` in `src/server/modules/invitations/accept.ts`) runs outside any shop context, because the person is not a member yet: it locks the invitation row, checks it is open, that the person is not already in the shop, and creates the membership in the same transaction; the trigger holds the owned-shop limit and refuses an accepted, revoked or expired invitation on its own (`invitation_unusable`, `MB008`). The invitation's fields are immutable after creation except the acceptance and revocation marks and the token hash a resend replaces.

By email, the invitation stores the lower-cased address and only an account signed in with it may accept. An address that belongs to a member of the shop is refused before anything is created or sent: members are found by `profiles.email`, which follows the account's verified address on every sign-in, with the code or with Google (`recordSignIn` in `src/server/modules/people/profile.ts`); profiles from before that column were filled from Supabase Auth by a migration that does nothing where there is no `auth` schema (the test database). `inviteMember` and `resendInvitation` take the shop row first (so the pending check and the hourly limit see a concurrent invitation) and write the invitation with one `invitation_emails` row, `pending`, holding the hash of the link it carries; the transaction commits. Only then `deliverInvitationEmail` sends the email, outside any transaction, and records the answer in a second short one: `sent` (and only then the trail's "envió el correo") or `failed`, which the pending list shows as "No se pudo enviar" with "Reintentar" (a resend). The hourly limit counts `sent` and `pending` emails, not `failed` ones. A link a resend replaced is recognised by that hash and says so. The `invitation_emails_log` trigger records each send and refuses a row whose invitation belongs to another shop (foreign keys skip row security).

The invitation page says what happened from a reason code (`?error=<reason>` from the accept action, or the link's own state): one heading and one message per reason in `describeInvitation` (`src/server/modules/shops/messages.ts`): not found, replaced, expired, used, revoked, for another email (never saying which), already a member, the shop gone, and the owner limit. A link whose shop was deleted reads as not found, since its invitation went with the shop. An unexpected failure keeps the offer and shows the error-id message, with the code its `action.failed` line carries (`?codigo=`, only in the id's own shape).

## The audit trail

`membership_events` records every membership change, every invitation (created, accepted, revoked), every invitation email that went out (`invitation.emailed`) and every change to the shop's details (`shop.updated`): who (`actor_id`), what (`action`, `from_role`, `to_role`), to whom (`subject_id`), when. The triggers `memberships_log`, `invitations_log`, `invitation_emails_log` and `shops_guard` write it on the same path as the writes, so no code path skips it; `app_user` has only `SELECT` on the table, and only owners see rows (policy `membership_events_owner`). It holds ids, no names: `listMembershipEvents` resolves names through `profiles`, so a person who left the shop reads as unknown.

## The platform operator

Guillermo, who runs MechaBoard, is not a shop role and has no "see everything" shortcut.

- A later panel (F6) shows platform data and usage counts, not shop data.
- A shop's data is reachable only through support access the shop's owner grants: limited in time and logged.
- The operator's account requires two-factor authentication.

## Outside a shop context

Sign-in and onboarding run before any shop context exists. `src/server/db/identity.ts` holds their data access only (a person's own memberships and profile, an invitation by its hash, and one transaction with named operations); the rules live in `src/server/modules` (`people/profile.ts`, `shops/create.ts` with the limit of 3 owned shops enforced in the same transaction with the profile row locked, `invitations/accept.ts`).

The email sign-in has two pages. `/entrar` posts `requestCode`, which asks Auth for the code, keeps the address and the time it went out in the `mechaboard_code` cookie (httpOnly, path `/entrar`, as long as the code lives: 600 s) and redirects to `/entrar/codigo`; the address is never in a URL. The code page posts `codeStep` (the code, another code, or "Usar otro correo", which forgets the cookie). The proxy decides where a person belongs with real redirects, since a page streams and its own redirect needs the scripts: signed out on a protected page → `/entrar?next=<that page>`; the code page without its cookie → `/entrar`; signed in, a sign-in page or an `/app` page with no shop cookie → `/auth/destino`, a route handler that decides with the database (the name step, a first shop, the chooser, or `next`, checked by `safeNext`). An action that sends a person on (the code step, leaving a shop) sets the shop cookie itself when one shop is left, since Next renders the redirect's target on the server with the action's own cookies and does not keep a cookie set along the way. With exactly one shop, `/auth/destino` remembers it and marks the way back (`?taller=1`): with the cookie the proxy drops the mark; without it the cookie did not stick, and the person gets the chooser instead of a loop. Every redirect answering a GET is a 303: WebKit can resend a 307 with the method that started the chain (a sign-in POST). It is a convenience: every page and action still checks the session, and where a page cannot go on it shows a notice with a link instead of redirecting from inside the stream (the `/app` shell without a shop, the chooser with fewer than two shops, `/crear-taller` and `/invitacion` before the name). `next` rides along every step in the URL (the code page, the name step, the first shop, the chooser) and through Google's callback; choosing a shop goes to it, never back to the step it came from (`nextAfter`), and the welcome note after a first shop shows wherever the person lands. Known behavior: the code step keeps one address per browser, so a second sign-in tab with another email takes over the first tab's step. Why a code failed comes from Auth's error code (`src/server/auth/code-step.ts`): `otp_expired` (a wrong code, or an expired one when the cookie says it went out 600 s ago or more), `over_request_rate_limit` (too many tries) and `over_email_send_rate_limit` (too many codes asked for).

## Code boundaries

Enforced by tools, not by memory (`eslint.config.mjs`; `tests/unit/boundaries.test.ts` proves each rule catches its violation). Import patterns check `@/` imports; a rule that resolves paths applies the same boundaries to relative and dynamic imports:

- Every file under `src/server` starts with `import "server-only"`: a client bundle that reaches it fails the build.
- `src/shared` holds what both sides need (the permission map, role labels and text, action results). It never imports from `@/server`, and neither do `src/lib`, `src/components` or `src/features`.
- A `"use client"` file never imports from `src/server`, not even a type.
- `@/server/db/client` (the owner connection) only from `tenant.ts` and `identity.ts`.
- `withShop` and `withAdvisoryLock` only from `src/server/modules`; `identity.ts` only from the modules and `src/server/auth`.
- Pages, actions and routes (`src/app`) import nothing from `@/server/db`: they read and write through module functions.
- Every export of a `"use server"` file is made by `publicAction`, `sessionAction` or `shopAction` (`src/server/actions/build.ts`; `tests/unit/actions.test.ts` checks it). Each validates its form with Zod, answers an `ActionResult` (`src/shared/result.ts`) and never throws except Next's redirect and notFound. A shop action needs the page's `shopId` and refuses a page of another shop. A refusal the builder or `mapDbError` explains logs `action.rejected` at the info level with its reason code (an invalid form: how many fields, and only the names the code declares); anything else logs `action.failed` at the error level (name, message, stack, cause, scrubbed of personal data; a database error only by its SQLSTATE, constraint and table, never its message or detail, which hold the failing row) with a six-character id, and the person reads "Algo salió mal… con el código <id>" (`src/server/log.ts`).
- A form takes its answer one way: `<form action>` gets the dispatch of `useActionState(action, null)`, so the browser posts it before the page's scripts arrive. Its fields are uncontrolled and named as the schema's keys. A failed answer carries `fieldErrors` (shown next to each field) and `values`, the text fields as sent, which the fields take as `defaultValue`: React empties a form after its action, and the refusal fills it again. A field React must remount to take new defaults (a `<select>`) is keyed by them. `tests/unit/forms.test.ts` fails on any `<form>` without an `action`. Every form passes its action through `staleSafe` (`src/lib/stale-action.ts`): when a deploy left the page with an action the server no longer knows (Next's `UnrecognizedActionError`), the answer is an ordinary refusal marked `stale`, shown in the form's own alert with "Recargar" and what was typed; a dialog or a button (`useAction`) shows a toast that stays. The page never turns into `error.tsx`, and `/version-nueva` logs `action.stale` at the info level (only for a request from this site's own pages). `staleSafe` hands React the action's own markers, so the form still posts before the scripts load. Without scripts a form saves, but a refusal comes back as a fresh form: Next 16 puts the answer in the page's data, not its HTML, so the error and the refill appear once the scripts run.

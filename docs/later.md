# Later

What F1 left to later phases, each with its phase and one line on why it waits. This replaced F1's pending list (F1-M).

## Before the first pilot

- **The deploy window.** `db:deploy:hosted` runs `prisma migrate deploy`, then the bootstrap, each committing on its own (`tools/hosted/hosted.mjs`, `DEPLOY_STEPS`). For the seconds between them the database has the new tables and columns but not the new functions, triggers, grants and policies, so a request that needs them fails: in F2-D, adding a customer did (`docs/deploy.md` §5.1). Proposal: one step that applies every pending migration and then the bootstrap in **one transaction**, since Postgres' DDL is transactional. It checks each pending migration's checksum and writes its `_prisma_migrations` row as Prisma does, sets a `lock_timeout` (a few seconds, retried) so a request waits on the tables being changed instead of failing, and commits once: other sessions see the old schema or the whole new one, never half. A migration that cannot run inside a transaction (`CREATE INDEX CONCURRENTLY`, an enum value added and used together) is refused by `check-migrations` and deployed alone, in its own PR. Why it waits: no shop works in the app yet, so the window costs nothing until the first pilot; `docs/deploy.md` §5.12 lists it.
- **The catalog's misses, seen in Administración** (F2-L in `docs/f2.md`). Every «Otra» and «Otro» saved is counted in `vehicle_catalog_misses`, but no screen shows them, so nobody adds them to the catalog yet: the vehicle form's note stopped promising «y los sumamos a la lista» (F2-E2). An `/admin` view of the misses by count, each with its make and model as typed, is what lets the sentence come back; adding to the catalog stays a migration. Why it waits: F2-L builds it.

## F3 (work orders)

- **A member's page.** Today a member is a row in Equipo (`#persona-<id>`), which every history links to (F2-E2). Once a member holds more than that row, such as the work orders assigned to them in F3 or the receptions they took (F2-F), they get a page of their own: their role and contacts as Equipo shows them, what they hold, and their lines from Historial, with the histories' names linking there instead of to the row. Why it waits: until F3 the page would hold nothing Equipo's row doesn't show.

## F6 (production)

- **Data-subject requests.** Access, rectification and deletion requests arrive by email and are handled by hand in Supabase; a record of each request and its answer. A deletion by hand runs `select app.delete_account('<correo>');` in the SQL editor (F2-C, `docs/deploy.md` §5.6), which deletes both halves of the account and Auth's log of it, so `/privacidad`'s promise holds for it too. Why it waits: needed once real people's data is in production, together with the legal review.
- **Deleting an owner's account.** The database refuses to leave a shop without an owner (`last_owner`; `app.delete_account` names the shop since F2-C), so the flow must first hand over or close every shop the person owns, then delete the account. Why it waits: part of the data-subject requests' work, and closing a shop needs "Deleting a shop" below.
- **Deleting a shop.** Nothing deletes a shop yet. When something does, the 90-day rule needs an anchor it leaves behind: `app.delete_abandoned_accounts()` dates a profile by its creation and its `member.left`/`member.removed` events, which go with the shop (`membership_events` cascade, and `memberships_log` writes nothing once the shop row is gone), so a former member would be deletable the next day. Record an event per member on deletion, or add the last sign-in to the `GREATEST`. Why it waits: no shop deletion exists before F6.
- **Production privilege check before the first production migration.** After `lockdown.sql`, inside a rolled-back transaction, `anon` and `authenticated` hold no effective privilege on `_prisma_migrations` or on a table the migration role creates (`has_table_privilege`, which counts PUBLIC and inherited roles); `pnpm db:check-rls` enforces it afterwards. Why it waits: a step of the production deploy itself.
- **Legal review of `/privacidad`** before the first production deploy. Why it waits: the text changes with each phase (1.10 with E3, 1.11 with F2-D2).
- **Support access.** Administración never reads a shop's own data (`docs/tenancy.md`, "The platform operator"); helping a shop needs the owner's grant, limited in time and logged (`app_support`). Why it waits: no shop to support before production.

## Done or dropped

- **`lockdown.sql`'s global `PUBLIC` function default:** fixed in PR #3 (`0a29d23`); nothing left.
- **A named account no job deleted:** done in F1-M, 90 days after the person's last shop or their profile (`docs/tenancy.md`, "Accounts without a shop").
- **Accounts the public Auth API could create:** done in F1-M, Auth's Before User Created hook (`docs/tenancy.md`, "Sign-in codes").
- **Profiles only through a `SECURITY DEFINER` function:** done in F2-B and F2-C's follow-up: `app.create_profile` is the only way to make one, and `app_self` holds no `INSERT` on `profiles` (`docs/tenancy.md`, "Who may make a profile").

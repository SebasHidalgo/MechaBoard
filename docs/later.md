# Later

What F1 left to later phases, each with its phase and one line on why it waits. This closed `docs/pending-f1.md` (F1-M).

## F2 (the first shop features)

- **Profiles only through a `SECURITY DEFINER` function.** A team link carries no address, so the database cannot tell a profile made on the way to a link from one a server bug made for anyone signed in (`app_self` holds `INSERT` on `profiles`). Why it waits: since F1-M Auth's hook refuses an account with no invitation and the daily job deletes a named account with no shop after 90 days, so a stray profile gives nothing lasting; the rule (a function taking the link's hash or finding a shop invitation for the verified address, `app_self` losing `INSERT`) goes with F2's first bootstrap change, which touches the same functions.

## F0 polish (the landing page, when the hero loop is re-rendered)

- **Brake-capture frame tolerance.** `tools/brake-capture/story.mjs` accepts `--story-p` within 0.00006 of the applied progress; a regression test that the capture never repeats a frame is pending. Why it waits: only the capture tooling; no shop or person is affected.
- **3D story verdict gate.** On a first visit the live 3D can start before the deferred GPU probe stores its verdict; a gate keeping 3D off until a verdict exists, with a test for a weak renderer. Why it waits: landing-page work, nothing in the app.

## F6 (production)

- **Data-subject requests.** Access, rectification and deletion requests arrive by email and are handled by hand in Supabase; a record of each request and its answer. A deletion by hand runs `SELECT app.forget_auth_log(<id>, <address>)` before deleting the account in the dashboard, so `/privacidad`'s promise (the account's own entries in Auth's log go with it) holds for it too. Why it waits: needed once real people's data is in production, together with the legal review.
- **Deleting an owner's account.** The database refuses to leave a shop without an owner (`last_owner`, `prisma/sql/bootstrap.sql`), so the flow must first hand over or close every shop the person owns, then delete the profile. Why it waits: part of the data-subject requests' work.
- **Deleting a shop.** Nothing deletes a shop yet. When something does, the 90-day rule needs an anchor it leaves behind: `app.delete_abandoned_accounts()` dates a profile by its creation and its `member.left`/`member.removed` events, which go with the shop (`membership_events` cascade, and `memberships_log` writes nothing once the shop row is gone), so a former member would be deletable the next day. Record an event per member on deletion, or add the last sign-in to the `GREATEST`. Why it waits: no shop deletion exists before F6.
- **Production privilege check before the first production migration.** After `lockdown.sql`, inside a rolled-back transaction, `anon` and `authenticated` hold no effective privilege on `_prisma_migrations` or on a table the migration role creates (`has_table_privilege`, which counts PUBLIC and inherited roles); `pnpm db:check-rls` enforces it afterwards. Why it waits: a step of the production deploy itself.
- **Legal review of `/privacidad`** before the first production deploy. Why it waits: the text changes with each phase (1.8 with F1-M).
- **Support access.** Administración never reads a shop's own data (`docs/tenancy.md`, "The platform operator"); helping a shop needs the owner's grant, limited in time and logged (`app_support`). Why it waits: no shop to support before production.

## Done or dropped

- **`lockdown.sql`'s global `PUBLIC` function default:** fixed in PR #3 (`0a29d23`); nothing left.
- **A named account no job deleted:** done in F1-M, 90 days after the person's last shop or their profile (`docs/tenancy.md`, "Accounts without a shop").
- **Accounts the public Auth API could create:** done in F1-M, Auth's Before User Created hook (`docs/tenancy.md`, "Sign-in codes").

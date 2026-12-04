# Pending for F1

## Data-subject requests

Access, rectification and deletion requests arrive by email and are handled by hand in Supabase. F1 should record each request and its answer.

## Deleting an owner's account

Access and deletion requests are a right under Ley 8968. Deleting a profile cascades its memberships, and the database refuses to leave a shop without an owner (`last_owner`, `prisma/sql/bootstrap.sql`). The deletion flow must therefore first hand over, or close, every shop the person owns, then delete the profile. Phase: the data-subject requests work (F1, with the record of each request).

## Open review threads from PR #2

CodeRabbit kept four threads open on PR #2; the fixes landed in PR #3 and the rest is tracked here.

- **Production privilege check before the first production migration.** Before the first `pnpm db:deploy` against production, repeat the check made on the dev project: after `lockdown.sql`, inside a rolled-back transaction, `anon` and `authenticated` hold no effective privilege on `_prisma_migrations` or on a table the migration role creates (`has_table_privilege`, which counts PUBLIC and inherited roles). `pnpm db:check-rls` enforces it afterwards. Phase: the production deploy (F6).
- **`lockdown.sql` global `PUBLIC` function default.** Fixed in PR #3 (`0a29d23`); the thread stayed open only because PR #2 was already merged. Nothing left.
- **Brake-capture frame tolerance.** `tools/brake-capture/story.mjs` accepts `--story-p` within 0.00006 of the applied progress; a regression test that the capture never repeats a frame is pending. Phase: the next landing capture work (F0 polish, when the hero loop is re-rendered).
- **3D story verdict gate.** On a first visit the live 3D can start before the deferred GPU probe stores its verdict; a gate that keeps 3D off until a verdict exists, with a test for a weak renderer, is pending. Phase: the next landing work (F0 polish).

## `/privacidad` and the app's accounts

Version 1.6 (F1-K, answer 9) describes the app's accounts as well as the pilot form: what is kept about each person and each shop, who sees it, leaving a shop, empty accounts, shop invitations, the sign-in limit's hashes, what Administración sees, and how to ask for a deletion. Still open: a legal review of the text before the first production deploy (F6).

## A profile without an invitation (R2's known limit)

R2 says only a person with an invitation gets a profile. The server holds it: it makes one only on the way to a usable team link, or for the address a shop invitation names. The database cannot hold it for a team link, which carries no address: to the database, a person with a link making their own profile looks like anyone making theirs as `app_self`. So a server bug that made a profile for anyone signed in would not be refused by the database (nobody reaches it but the server: `authenticated` holds nothing); it would only give them a name, never a shop. Proposal: profiles are made only through a `SECURITY DEFINER` function that takes the link's hash (or finds a shop invitation for the verified address), and `app_self` loses `INSERT` on `profiles`. Phase: F1's next database change.

A name given for an invitation outlives it, by design: Sus datos makes the profile before Su taller opens the shop (so a person can come back to it), and a team link's acceptance can fail after the name step. If that invitation then expires, is annulled, or the acceptance fails, the person keeps a named account with no shop, which the daily job never deletes (`/privacidad`: a named account is deleted on request). Proposal, if it matters: the daily job also deletes named profiles with no membership, no open invitation and no sign-in for 30 days, with `/privacidad` saying so.

## Support access

Administración never reads a shop's own data (`docs/tenancy.md`, "The platform operator"). Reading it to help a shop needs the owner's grant, limited in time and logged: `app_support`, F6.

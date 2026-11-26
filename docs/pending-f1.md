# Pending for F1

## Retention of pilot requests

`/privacidad` promises that pilot requests are deleted after 12 months unless the shop becomes a client. Nothing deletes them yet: F0 has no scheduled jobs.

When F1 adds jobs, add a daily job that deletes `pilot_requests` rows older than 12 months, except those linked to a shop that became a client (that link does not exist yet either). Until then, check by hand: the first rows can only reach 12 months in November 2027.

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

## `/privacidad` covers only the pilot form

The privacy page describes the pilot form's data. Before production it must also cover the app's users (name, phone, email, role, the shops they belong to, the audit trail of who changed what) and the people invited by email (their address, kept with the invitation and masked in the trail), with the same rights and the same contact. Phase: before the first production deploy (F6), with Guillermo's review of the text.

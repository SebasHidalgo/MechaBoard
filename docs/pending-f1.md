# Pending for F1

## Retention of pilot requests

`/privacidad` promises that pilot requests are deleted after 12 months unless the shop becomes a client. Nothing deletes them yet: F0 has no scheduled jobs.

When F1 adds jobs, add a daily job that deletes `pilot_requests` rows older than 12 months, except those linked to a shop that became a client (that link does not exist yet either). Until then, check by hand: the first rows can only reach 12 months in November 2027.

## Data-subject requests

Access, rectification and deletion requests arrive by email and are handled by hand in Supabase. F1 should record each request and its answer.

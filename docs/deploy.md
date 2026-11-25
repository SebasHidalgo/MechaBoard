# Deploy (Vercel)

The site is not public. Every Vercel URL, production included, sits behind Vercel Authentication until Guillermo chooses a paid plan: the Hobby plan does not allow commercial use.

## Variables

Set in **Project → Settings → Environment Variables**, for **Preview** and **Production**. All are server-only; none starts with `NEXT_PUBLIC_`, so none reaches the browser.

| Variable                                                           | What it is                                                                                   |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                     | Supabase pooled connection (transaction mode, port 6543)                                     |
| `DIRECT_URL`                                                       | Supabase session connection (port 5432); used by `prisma migrate` only                       |
| `RESEND_API_KEY`                                                   | Resend API key                                                                               |
| `LEAD_NOTIFY_EMAIL`                                                | Where new pilot requests are emailed; the Resend account's own address until a domain exists |
| `IP_HASH_SALT`                                                     | Random secret for the salted IP hash (rate limit); generate a new one for Vercel             |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase project URL and publishable key; public by design                                   |

Never set on Vercel: `ENABLE_DEV_ROUTES`, `NEXT_PUBLIC_BRAKE_TEST`, `PILOT_FAKE`, `BLENDER_BIN`, and the `auth:sync` secrets (`SUPABASE_ACCESS_TOKEN`, `GOOGLE_OAUTH_CLIENT_SECRET`, `RESEND_SMTP_KEY`). (`ENABLE_DEV_ROUTES` and `PILOT_FAKE` are ignored on `VERCEL_ENV=production` anyway, but Preview would honour them.)

## Region

Put the functions next to the database: **Settings → Functions → Function Regions**.

- The current Supabase dev project is in AWS `us-west-2` (Oregon): use `pdx1`.
- If production gets its own Supabase project in East US (`us-east-1`): use `iad1`.

Hobby allows a single function region.

## Protection

**Settings → Deployment Protection → Vercel Authentication → All Deployments.** Hobby includes this scope. "Standard Protection" leaves production domains public, so it is not enough. Do not add a custom domain until the site goes public. Password Protection is a Pro add-on and is not needed.

## Database

Migrations run from a developer machine, never from the build. Each command runs four steps:

1. **Lockdown** (`prisma/sql/lockdown.sql`, idempotent): revokes default and existing privileges in `public` from `anon` and `authenticated`. Deny by default: even a deploy that stops halfway leaves no new table reachable through the Data API.
2. **Migrate.**
3. **Bootstrap:** RLS on for every table in `public`, including Prisma's `_prisma_migrations`.
4. **Check:** fails if any table has RLS off, and lists any Data API grants.

```sh
pnpm db:migrate   # dev project: prisma migrate dev
pnpm db:deploy    # production: prisma migrate deploy
```

A future table that needs the Data API or Realtime gets explicit `GRANT`s to `anon`/`authenticated` plus RLS policies, in its migration, on purpose.

`pnpm db:deploy` reads `DIRECT_URL` from the environment (or `.env.local`); point it at the production project. Never run `prisma migrate` on its own, and never `prisma db push`.

## Email

Resend sends from `onboarding@resend.dev`, which only delivers to the Resend account's own address. A verified domain is needed before any email goes to a shop.

## Auth (Supabase)

The Auth settings live in `supabase/auth/` and are applied with `pnpm auth:sync` (dry run) and `pnpm auth:sync --apply`. The script calls only GET and PATCH on `/v1/projects/{ref}/config/auth`, never prints a secret, and confirms afterwards that every setting took. It covers:

- the site URL and the redirect allow-list (localhost, the LAN address, Vercel previews and production);
- 6-digit email codes that expire in 10 minutes;
- SMTP through Resend, sender "Llave";
- the Spanish code template;
- the Google provider.

Change a setting in the files, then run the sync; never in the dashboard. Until there is a domain, codes reach only the Resend account's own address; Google works for anyone. Google's OAuth client must list `<NEXT_PUBLIC_SUPABASE_URL>/auth/v1/callback` as an authorized redirect URI.

# A new environment from zero

Every hosted piece, in order: Supabase, Resend, Google, the Supabase access token, the database, Auth, Vercel. Each value goes where `docs/environment.md` says; nothing real is ever committed. `<project-ref>` is the Supabase project's id (the subdomain of its URL); the current production URL is `https://llave-three.vercel.app`.

The site is not public. Every Vercel URL, production included, sits behind Vercel Authentication until Guillermo chooses a paid plan: the Hobby plan does not allow commercial use.

## 1. Supabase project

1. supabase.com/dashboard → **New project**.
   - **Organization:** yours. **Name:** `llave` (or `llave-<env>`).
   - **Database password:** **Generate a password**; keep it in a password manager. It goes into `DATABASE_URL` and `DIRECT_URL`.
   - **Region:** **West US (Oregon)**, AWS `us-west-2` (the Vercel functions run next to it, §7).
   - Security options: the defaults. `pnpm db:deploy` revokes every Data API grant either way (§5).
2. Postgres 17 is required (the local stack and the tests use 17). Check in **SQL Editor**: `SHOW server_version;`.
3. **Connect** (top bar) → **Connection String** → type **URI**:
   - **Transaction pooler** (port 6543) → `DATABASE_URL`. The app runs through it; `withShop` keeps everything transaction-local, so the pooler is safe.
   - **Session pooler** (port 5432) → `DIRECT_URL`. Migrations and the RLS check only. The direct connection (`db.<project-ref>.supabase.co`) is IPv6-only; use the session pooler.
   - Replace `[YOUR-PASSWORD]` in both with the database password, percent-encoded if it has reserved characters (`#` → `%23`, `@` → `%40`, `/` → `%2F`, `:` → `%3A`, `?` → `%3F`, `%` → `%25`); otherwise the URL breaks.
4. **Project Settings → Data API → Project URL** → `NEXT_PUBLIC_SUPABASE_URL` (`https://<project-ref>.supabase.co`).
5. **Project Settings → API Keys → Publishable key** → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`). Never use the secret key: the app does not need it.

## 2. Resend

1. resend.com → sign up (the account's own address receives everything until a domain is verified).
2. **API Keys → Create API Key**, twice, each with permission **Sending access** and domain **All domains**; each key is shown only once:
   - `llave-app` → `RESEND_API_KEY` (Vercel; the pilot form's email);
   - `llave-supabase-smtp` → `RESEND_SMTP_KEY` (`.env.local` only; `auth:sync` makes it Supabase Auth's SMTP password).
3. `LEAD_NOTIFY_EMAIL` = the Resend account's own address.

Until a domain is verified, mail goes only from `onboarding@resend.dev` and only to the Resend account's own address: pilot requests reach the account owner, but sign-in codes reach nobody else. A verified domain is needed before any email goes to a shop.

Later, with a domain:

1. **Domains → Add Domain**: a subdomain such as `mail.<domain>`, region North Virginia (us-east-1) unless there is a reason to change it.
2. Publish the records Resend lists at the DNS provider: the SPF TXT and the MX on the bounce subdomain (`send.…`), the DKIM TXT (`resend._domainkey.…`), and a DMARC TXT at `_dmarc.<domain>` (start with `v=DMARC1; p=none;`). Then **Verify**.
3. Switch the senders: `smtp.sender_email` in `supabase/auth/config.json` (then §6), and `APP_EMAIL_FROM` on Vercel (an address on the domain, used by every email the app sends; then redeploy). Then `LEAD_NOTIFY_EMAIL` may be any address.

## 3. Google sign-in (Google Cloud)

1. console.cloud.google.com → project picker → **New project**: name `Llave`, no organization needed → **Create**, and select it.
2. **Google Auth Platform** (search for it; it replaced "OAuth consent screen") → **Get started**:
   - **App information:** app name `MechaBoard`; user support email: an address you own.
   - **Audience:** **External**.
   - **Contact information:** your address. Accept the policy → **Create**.
3. **Branding** → **Authorized domains**: add `<project-ref>.supabase.co` and `llave-three.vercel.app` (both `supabase.co` and `vercel.app` are public suffixes, so Google wants the full name). Optionally the home page and `/privacidad` as the privacy policy link. **Save**.
4. **Data Access → Add or remove scopes**: `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` (all non-sensitive, so no verification) → **Update** → **Save**.
5. **Audience → Publishing status:** while **Testing**, only the **Test users** listed there (up to 100) can sign in. For anyone with a Google account: **Publish app** (In production).
6. **Clients → Create client**:
   - **Application type:** Web application. **Name:** `Llave web`.
   - **Authorized JavaScript origins:** `https://llave-three.vercel.app`, `http://localhost:3000`.
   - **Authorized redirect URIs:** `https://<project-ref>.supabase.co/auth/v1/callback`.
   - **Create**; copy the **Client ID** → `GOOGLE_OAUTH_CLIENT_ID` and the **Client secret** → `GOOGLE_OAUTH_CLIENT_SECRET`, both into `.env.local` only. The secret is shown in full only now; later, **Add secret** makes a new one.

Google's account chooser names `<project-ref>.supabase.co` as the destination until Supabase Auth has a custom domain.

## 4. Supabase access token (for `auth:sync`)

`pnpm auth:sync` calls only GET and PATCH `/v1/projects/{ref}/config/auth` on the Management API.

1. supabase.com/dashboard/account/tokens (account menu → **Access Tokens**) → **Generate new token**.
2. Scope it to this project only, with exactly two permissions: **Auth Config: read-write** and **Project Settings: read-write** (the PATCH needs both). Nothing else.
3. Name `llave auth:sync <machine>`; expiry: the shortest that covers the work (e.g. 30 days). Generate a new one when it runs out (`auth:sync` then fails with `GET config/auth: 401`).
4. Copy it (`sbp_…`) → `SUPABASE_ACCESS_TOKEN` in `.env.local` only. Never on Vercel or CI.

## 5. Database

Migrations run from a developer machine, never from the build. Point `DIRECT_URL` in `.env.local` at the new project's session pooler (§1.3), then:

```sh
pnpm db:deploy
```

It runs four steps:

1. **Lockdown** (`prisma/sql/lockdown.sql`, idempotent): revokes default and existing privileges in `public` from `anon` and `authenticated`. Deny by default: even a deploy that stops halfway leaves no new table reachable through the Data API.
2. **Migrate:** `prisma migrate deploy`.
3. **Bootstrap** (`prisma/sql/bootstrap.sql`): RLS on for every table in `public`, including Prisma's `_prisma_migrations`; the `app_user` role, its grants and the shop policies.
4. **Check** (`pnpm db:check-rls`): fails if any table has RLS off, if `anon` or `authenticated` hold any privilege, or if `app_user` can log in or bypass RLS.

`pnpm db:migrate` is the same with `prisma migrate dev`, for creating a migration. Never run `prisma migrate` on its own, and never `prisma db push`. A future table that needs the Data API or Realtime gets explicit `GRANT`s to `anon`/`authenticated` plus RLS policies, in its migration, on purpose.

`pnpm db:seed` loads sample data (Ñ names, fixed ids). Local and test databases only, never production.

## 6. Auth settings

The Auth settings live in `supabase/auth/` and are applied by `pnpm auth:sync`, never by hand in the dashboard. It reads `NEXT_PUBLIC_SUPABASE_URL` and the four `auth:sync` values from `.env.local`, never prints a secret, and confirms afterwards that every setting took. It covers:

- the site URL and the redirect allow-list;
- 6-digit email codes that expire in 10 minutes, at most 30 emails an hour;
- SMTP through Resend (`smtp.resend.com:465`, user `resend`), sender "MechaBoard";
- the Spanish code template (colours from the design tokens, name from `src/lib/brand.ts`);
- the Google provider.

1. Edit `supabase/auth/config.json`:
   - `site_url`: the production URL, `https://llave-three.vercel.app`.
   - `redirect_allow_list`: `http://localhost:3000/**`, `http://127.0.0.1:3000/**`, production (`https://llave-three.vercel.app/**`) and the previews (`https://llave-*-<vercel-team-slug>.vercel.app/**`). No plain-http LAN address: phones test against the branch's Vercel preview (README, "Testing on a phone").
2. `pnpm auth:sync`: dry run; lists each setting that differs (secrets only as "set on apply").
3. `pnpm auth:sync --apply`: writes them and the two secrets, then checks the answer.

## 7. Vercel

1. vercel.com → **Add New… → Project → Import Git Repository**: the GitHub repo (grant the Vercel app access to it). **Framework Preset:** Next.js. **Root Directory:** `./`. Build and install commands: the defaults (pnpm comes from `packageManager`).
2. **Settings → Environment Variables**, each for **Preview** and **Production** (not Development):

   | Variable                               | Value                                                   |
   | -------------------------------------- | ------------------------------------------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`             | §1.4                                                    |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | §1.5                                                    |
   | `DATABASE_URL`                         | §1.3, transaction pooler (mark **Sensitive**)           |
   | `RESEND_API_KEY`                       | §2, `llave-app` (mark **Sensitive**)                    |
   | `LEAD_NOTIFY_EMAIL`                    | §2.3                                                    |
   | `IP_HASH_SALT`                         | a new random one (`docs/environment.md`); **Sensitive** |

   Optional on Vercel: `APP_EMAIL_FROM` (empty until a domain is verified). Never on Vercel: `DIRECT_URL`, `ENABLE_DEV_ROUTES`, `NEXT_PUBLIC_BRAKE_TEST`, `PILOT_FAKE`, `PILOT_FAKE_LOG`, `BLENDER_BIN`, and the `auth:sync` values (`SUPABASE_ACCESS_TOKEN`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `RESEND_SMTP_KEY`). `ENABLE_DEV_ROUTES` and `PILOT_FAKE` are ignored on production, but Preview would honour them; the build refuses `NEXT_PUBLIC_BRAKE_TEST=1` on production.

   A build without the six fails at `next.config.ts` with the list of what is missing. Add them, but redeploy only after step 4.

3. **Settings → Functions → Function Region:** next to the database. `us-west-2` (Oregon) → `pdx1`; a project in East US (`us-east-1`) → `iad1`. Hobby allows a single function region.
4. **Settings → Deployment Protection → Vercel Authentication → All Deployments**, before any production deploy that works. Hobby includes this scope. "Standard Protection" leaves production domains public, so it is not enough. Password Protection is a Pro add-on and is not needed. Do not add a custom domain until the site goes public. Then **Deployments → ⋯ → Redeploy**.
5. The production URL is `https://llave-three.vercel.app` (**Settings → Domains**). If it changes, update `site_url` and the allow-list in `supabase/auth/config.json`, then run `pnpm auth:sync --apply` (§6); update the Google origin and authorized domain (§3) and `url` in `src/lib/brand.ts`, then redeploy.

## 8. Checklist

- [ ] Supabase project in West US (Oregon), Postgres 17; database password in a password manager.
- [ ] Two Resend keys, sending access only: `RESEND_API_KEY` on Vercel, `RESEND_SMTP_KEY` in `.env.local`.
- [ ] Google client: origins, redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`, scopes; test users added or the app published.
- [ ] Scoped Supabase token (Auth Config and Project Settings, read-write) in `.env.local` only.
- [ ] `pnpm db:deploy` ends with "RLS is on for all … table(s)"; no seed on production.
- [ ] `pnpm auth:sync --apply` ends with "Applied: …".
- [ ] Vercel: six variables on Preview and Production, none of the forbidden ones; region `pdx1`; Vercel Authentication on All Deployments.
- [ ] On the deployed URL: the landing loads, `/design` answers 404 on production, a code sign-in reaches the Resend account's own address, Google sign-in works for a test user.
- [ ] `.env.local` was never committed; nothing real in any committed file.

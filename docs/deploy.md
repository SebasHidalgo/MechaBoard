# A new environment from zero

Every hosted piece, in order: Supabase, Resend, Google, the Supabase access token, the database, Auth, Vercel, the domain. Each value goes where `docs/environment.md` says; nothing real is ever committed. `<project-ref>` is the Supabase project's id (the subdomain of its URL); production is `https://www.mechaboard.com` (§8); the project's own Vercel address (`<project>.vercel.app`; this one's is `llave-three.vercel.app`) redirects to `www`.

The site is not public. Every Vercel URL, production included, sits behind Vercel Authentication until Guillermo chooses a paid plan: the Hobby plan does not allow commercial use.

## 0. Before you start

- Accounts: Supabase (an organization), Resend, Google Cloud, and Vercel (Hobby) signed in with GitHub, with access to the repo (it is private: Guillermo adds you on GitHub).
- A domain at a registrar (this one is at Hostinger, §8).
- The repo cloned and installed on your machine, as the README's quick start says (`pnpm install`): the hosted commands run from it.
- On Windows, PowerShell for `pnpm db:deploy:hosted` and `pnpm auth:sync`: Git Bash's window gives them no terminal to type the project ref in.
- One environment: `supabase/auth/config.json`, `APP_URL`, the Google client and the hosted file all describe production.

## 1. Supabase project

1. supabase.com/dashboard → **New project**.
   - **Organization:** yours. **Name:** `mechaboard`.
   - **Database password:** **Generate a password**; keep it in a password manager. It is the owner's (`postgres`) and goes into `DIRECT_URL` only (§5); the app logs in as its own role, with a password of its own (§5, "The app's connection").
   - **Region:** **West US (Oregon)**, AWS `us-west-2` (the Vercel functions run next to it, §7).
   - Security options: the defaults. `pnpm db:deploy` revokes every Data API grant either way (§5).
2. Postgres 17 is required (the local stack and the tests use 17). Check in **SQL Editor**: `SHOW server_version;`. If it starts with another major version, deploy nothing until it does: Supabase chooses it when the project is created.
3. **Connect** (top bar) → **Connection String** → type **URI**:
   - **Transaction pooler** (port 6543): the app runs through it, as `mechaboard_runtime`; every context keeps everything transaction-local, so the pooler is safe. Its `DATABASE_URL` comes whole from §5 ("The app's connection"), never from this string, which logs in as the owner.
   - **Session pooler** (port 5432) → `DIRECT_URL` in `.env.hosted` (§5), never `.env.local`. Migrations and the RLS check only. The direct connection (`db.<project-ref>.supabase.co`) is IPv6-only; use the session pooler.
   - Replace `[YOUR-PASSWORD]` with the database password, percent-encoded if it has reserved characters (`#` → `%23`, `@` → `%40`, `/` → `%2F`, `:` → `%3A`, `?` → `%3F`, `%` → `%25`); otherwise the URL breaks.
4. **Project Settings → Data API → Project URL** → `NEXT_PUBLIC_SUPABASE_URL` (`https://<project-ref>.supabase.co`).
5. **Project Settings → API Keys → Publishable key** → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`). Never use the secret key: the app does not need it.
6. **Project Settings → JWT Keys:** the current key should be ECC (P-256), so `getClaims` verifies a session without asking Auth (`docs/tenancy.md`, "Shared computers"). If it is the legacy HS256 secret, make an ECC standby key there and rotate to it; then "Turning off the legacy keys", below.

### Turning off the legacy keys (F1-J)

The app and its tools use only the publishable key (`src/proxy.ts`, `src/server/auth/supabase.ts`; the local stack's is one too) and the project's ECC signing key; `auth:sync` uses an access token (`sbp_…`, §4), which these steps do not touch. Nothing reads the legacy `anon` or `service_role` keys, which are JWTs signed with the old HS256 secret, and since F1-J the build refuses an `eyJ…` key in `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`src/lib/env.mjs`). So both legacy pieces can go, in this order (Supabase requires the keys off before the secret is revoked):

1. **Before merging F1-J:** Vercel → **Settings → Environment Variables** → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, on Production and Preview, starts with `sb_publishable_`. If it starts with `eyJ`, set step 5's key first and redeploy: F1-J's build stops on the legacy one.
2. **Disable the legacy API keys:** Supabase → **Project Settings → API Keys** → the legacy keys (`anon`, `service_role`): their "last used" shows no recent use; then deactivate them. Way back: the same place, re-activate them.
3. **Check production:** a code sign-in, a Google sign-in, the team page (it reads the database) and the pilot form. If any fails, re-activate the keys (step 2) and send Claude what failed.
4. **Revoke the previous key:** **Project Settings → JWT Keys** → **Previously used keys** → the legacy HS256 secret → **Revoke**. Sessions are signed with the ECC key since the rotation, and each token lives 1 hour, so no one is signed out. Way back: the revoked key's menu → **Move to standby**, then rotate to it; Supabase never lets the legacy secret be deleted, so this stays possible. Supabase throttles each change to a key for about 5 minutes.
5. **Check production again** as in step 3.

## 2. Resend

1. resend.com → sign up (the account's own address receives everything until a domain is verified).
2. **API Keys → Create API Key**, twice, each with permission **Sending access** and domain **All domains**; each key is shown only once:
   - `mechaboard-app` → `RESEND_API_KEY` (Vercel; the pilot form's email);
   - `mechaboard-supabase-smtp` → `RESEND_SMTP_KEY` (`.env.hosted` only, §5; `auth:sync` makes it Supabase Auth's SMTP password).
3. `LEAD_NOTIFY_EMAIL` = the Resend account's own address.

Until a domain is verified, mail goes only from `onboarding@resend.dev` and only to the Resend account's own address: pilot requests reach the account owner, but sign-in codes reach nobody else. A verified domain is needed before any email goes to a shop. Until then `APP_EMAIL_FROM` is `onboarding@resend.dev` in the hosted file (§5), since `pnpm auth:sync` needs a sender, and on Vercel Production, whose build requires a sender (`PRODUCTION_ONLY`); Preview may leave it empty.

With the domain (§8):

1. **Domains → Add Domain**: `mechaboard.com`, region North Virginia (us-east-1) unless there is a reason to change it.
2. Publish the records Resend lists at the DNS provider: the SPF TXT and the MX on the bounce subdomain (`send.…`), the DKIM TXT (`resend._domainkey.…`), and a DMARC TXT at `_dmarc.<domain>` (start with `v=DMARC1; p=none;`). Then **Verify**.
3. Set `APP_EMAIL_FROM` (a bare address on the domain, for example `no-responder@<domain>`) on Vercel, in `.env.local` and in `.env.hosted`. Nobody reads it: the sign-in code email says not to reply and gives `contacto@<domain>`, and the app's other emails carry that address as their `Reply-To`. Then redeploy and run `pnpm auth:sync --apply` (§6): the app's emails and the sign-in codes share it. Then `LEAD_NOTIFY_EMAIL` may be any address.

## 3. Google sign-in (Google Cloud)

1. console.cloud.google.com → project picker → **New project**: name `MechaBoard`, no organization needed → **Create**, and select it.
2. **Google Auth Platform** (search for it; it replaced "OAuth consent screen") → **Get started**:
   - **App information:** app name `MechaBoard`; user support email: an address you own.
   - **Audience:** **External**.
   - **Contact information:** your address. Accept the policy → **Create**.
3. **Branding** → **Authorized domains**: add `<project-ref>.supabase.co` and `mechaboard.com` (`supabase.co` is a public suffix, so Google wants the full name). Optionally the home page and `/privacidad` as the privacy policy link. **Save**.
4. **Data Access → Add or remove scopes**: `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` (all non-sensitive, so no verification) → **Update** → **Save**.
5. **Audience → Publishing status:** while **Testing**, only the **Test users** listed there (up to 100) can sign in. For anyone with a Google account: **Publish app** (In production).
6. **Clients → Create client**:
   - **Application type:** Web application. **Name:** `MechaBoard web`.
   - **Authorized JavaScript origins:** `https://www.mechaboard.com`, `http://localhost:3000`.
   - **Authorized redirect URIs:** `https://<project-ref>.supabase.co/auth/v1/callback`.
   - **Create**; copy the **Client ID** → `GOOGLE_OAUTH_CLIENT_ID` and the **Client secret** → `GOOGLE_OAUTH_CLIENT_SECRET`, both into `.env.hosted` only (§5). The secret is shown in full only now; later, **Add secret** makes a new one.

Google's account chooser names `<project-ref>.supabase.co` as the destination until Supabase Auth has a custom domain.

## 4. Supabase access token (for `auth:sync`)

`pnpm auth:sync` calls only GET and PATCH `/v1/projects/{ref}/config/auth` on the Management API.

1. supabase.com/dashboard/account/tokens (account menu → **Access Tokens**) → **Generate new token**.
2. Scope it to this project only, with exactly two permissions: **Auth Config: read-write** and **Project Settings: read-write** (the PATCH needs both). Nothing else.
3. Name `mechaboard auth:sync <machine>`; expiry: the shortest that covers the work (e.g. 30 days). Generate a new one when it runs out (`auth:sync` then fails with `GET config/auth: 401`).
4. Copy it (`sbp_…`) → `SUPABASE_ACCESS_TOKEN` in `.env.hosted` only (§5). Never in `.env.local`, on Vercel or CI.

## 5. Database

### The hosted project

Nothing on a developer machine reaches the hosted project by default. `.env.local` points to the local stack only: `pnpm dev`, a local `next build` or `next start` (unless Vercel itself runs it), every `prisma` command that connects, `db:check-rls`, `db:seed` and every test refuse any other host, including one given on the command line (`src/lib/env.mjs`, tested in `tests/unit/local-only.test.ts`). The hosted project's values live in a second gitignored file, `.env.hosted`, which only two commands read: `pnpm db:deploy:hosted` and `pnpm auth:sync` (§6). Each needs a person at a terminal who types the project ref (in the dashboard's URL, `supabase.com/dashboard/project/<project-ref>`); any other answer, or no terminal, runs nothing. Claude Code is denied both commands and the file, and a hook blocks the usual spellings of them; the hook is a guard against mistakes, not a sandbox (`docs/environment.md`, "The hosted project"). These checks cover the repo's own commands; a separate Prisma config file or a hand-made connection would have to be given the hosted address on purpose.

Set it up once: create `.env.hosted` next to `.env.local` with `DIRECT_URL` (the session pooler, §1.3) and the four `auth:sync` values plus `APP_EMAIL_FROM` (`onboarding@resend.dev` until the domain is verified, §2; then the domain's address), as `docs/environment.md` lists them. It can live outside the repo instead (`docs/environment.md`, "Where the file lives"). Nothing hosted stays in `.env.local`: if its `DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL` or publishable key are another project's, delete those lines and run `pnpm local:start`, which adds the local stack's.

### Deploying

Migrations run from a developer machine, never from the build:

```sh
pnpm db:deploy:hosted
```

It asks for the project ref, then runs `db:deploy`'s five steps against the hosted database (`pnpm db:deploy` alone runs them on the local stack):

1. **The migrations' check** (`pnpm db:check-migrations`, before anything is applied): every migration the database already applied must still be its file in `prisma/migrations`, unchanged (Prisma keeps each one's SHA-256). Otherwise it stops with one line per migration and applies nothing: `<migration> differs from what this database applied` (its file was edited after it ran: restore it from git, and make the change a new migration), or `<migration> is applied to this database but is not in prisma/migrations` (an older checkout: deploy from `main`, or a branch made from it after that migration). On a local stack only, `pnpm local:stop --reset` then `pnpm local:start` starts it again from the files (deleting its data; the start seeds the sample data again).
2. **Lockdown** (`prisma/sql/lockdown.sql`, idempotent): revokes default and existing privileges in `public` from `anon` and `authenticated`. Deny by default: even a deploy that stops halfway leaves no new table reachable through the Data API.
3. **Migrate:** `prisma migrate deploy`.
4. **Bootstrap** (`prisma/sql/bootstrap.sql`, one transaction: a failure applies nothing): RLS on for every table in `public`, including Prisma's `_prisma_migrations`, and forced on every shop's table; the `app_user` role, its grants, the shop policies, the guard triggers and their functions. Where a newer bootstrap ran, it stops first with `bootstrap: this database ran bootstrap <version>, and this file is <version>: an older checkout`, and applies nothing ("Deploy forward only", below). If a shop's table belongs to a role without `BYPASSRLS`, it stops first with `bootstrap: <table> (owner <role>) would read none of its own rows once RLS is forced`, and applies nothing.
5. **Check** (`pnpm db:check-rls`): fails on anything that would let RLS pass by mistake, with one line per problem (the full list is in `docs/tenancy.md`, "The database's safety net").

A migration that adds a rule checks the existing rows first. If some break it, the deploy stops there with Prisma's `P3018` and a line such as `invitations: 2 row(s) hold an address that is not lower-case and trimmed (rule invitations_email_normalized)`; nothing of that migration is applied, and until it is marked rolled back every deploy stops with `P3009`. Then:

1. Fix those rows as the line says, in the Supabase SQL editor (it names the query that finds them).
2. `pnpm db:deploy:hosted --rolled-back <migration>`, with the migration's folder name from the error (for example `20261128100000_invitation_rules`): after the same typed ref, it runs only `prisma migrate resolve --rolled-back <migration>` against the hosted database. A name that is not a folder in `prisma/migrations` runs nothing.
3. `pnpm db:deploy:hosted` again.

Locally the same is `pnpm exec prisma migrate resolve --rolled-back <migration>`.

Between the migrate step and the bootstrap step (a few seconds), the database has a migration's new tables and columns but not yet the bootstrap's new functions, triggers, grants and policies, so a request that needs one fails in that window. For example, after `20261128100000_invitation_rules`, until the bootstrap added `invitations_supersede`, inviting by email an address whose earlier invitation had expired answered "Algo salió mal" (the one-open-invitation index, without the trigger that marks the expired one). Every function and trigger lives only in `bootstrap.sql` (Guillermo's decision): deploy when nobody is inviting or changing the team.

Deploy before merging: a branch that changes the migrations or the bootstrap runs `pnpm db:deploy:hosted` from that branch, then merges. Its code expects the new schema (for example, an email invitation reads `superseded_at`), while `main`'s code keeps working on it: every migration is checked against `main`'s code with `pnpm db:test:main`, which deploys this branch's schema to a scratch database of its own (`mechaboard_main`, on the local test server) and runs `main`'s database tests there, from a checkout of `main` it makes and removes. `main`'s tests apply `main`'s bootstrap, so they never run on the test database the branch's own tests use; and the four that test the schema itself rather than `main`'s code on it are left out (its bootstrap test, which applies `main`'s bootstrap over the branch's, its rules snapshots, its `db:check-rls` test and its migrations' check, which rightly calls `main` an older checkout once the branch adds a migration). Read its failures: each one is something `main`'s code does that the new schema refuses, a test of `main`'s that names the old schema's own refusal (a code that changed for the same refusal), or a test whose own setup needs what the change takes away (a test acting as a member on the owner's connection, once the owner may not). The local databases are shared by every checkout on the machine, and a newer branch's bootstrap refuses an older one after it ("Deploy forward only", below): to go back to an older branch locally, start them again, `docker rm -f mechaboard-pg` for the test database (`pnpm db:test` recreates it) and `pnpm local:stop --reset` then `pnpm local:start` for the stack (its sample data comes back). Previews share the hosted database, so such a branch's preview fails until its deploy has run.

When a change would break `main`'s code (taking away a privilege or a column `main` still reads), it ships in two steps. The branch's own PR carries the code that no longer needs the old access, and the database change that adds what that code needs; deploy it, then merge it, as above. A follow-up PR, on a branch named after it (`<branch>-followup`), takes the old access away. Run it only after the first PR is merged and Vercel's production deployment of `main` shows **Ready**, so no deployed code needs the old access any more: `pnpm db:deploy:hosted` from the follow-up branch, then merge it. Its own schema is checked against the first PR's code before then with `pnpm db:test:main <first branch>`.

Deploy forward only: once a deploy applied this branch's migrations or its bootstrap, never run an older checkout's deploy on that database (it would bring back what the newer one took away). Two checks hold this for every checkout from R4 on: the migrations' check (step 1) stops a checkout that lacks a migration the database applied, and the bootstrap stops before anything when the database ran a newer bootstrap (`app.bootstrap_runs`; each change to `bootstrap.sql` gives it a newer version, listed in `prisma/sql/bootstrap-versions.txt`, `tests/unit/bootstrap-version.test.ts`). A checkout from before R4 has neither, and Prisma itself does not stop on a migration it lacks: deploy only from the branch being shipped, or `main` once it is merged.

`pnpm db:migrate` is the same with `prisma migrate dev`, for creating a migration. Never run `prisma migrate` on its own, and never `prisma db push`. A future table that needs the Data API or Realtime gets explicit `GRANT`s to `anon`/`authenticated` plus RLS policies, in its migration, on purpose.

### The app's connection

The app never logs in as the owner. Its `DATABASE_URL` logs in as `mechaboard_runtime`, which the bootstrap creates: it holds nothing itself and only switches to its contexts' roles (`docs/tenancy.md`, "Contexts"), so even a bug in a query cannot read past RLS. Its password is set by one command, after the deploy:

```sh
pnpm db:deploy:hosted --runtime-password
```

After the same typed ref, it generates a random password, gives it to `mechaboard_runtime` as a SCRAM verifier (made on your machine: the password itself reaches neither the database, nor its logs, nor any command line), and prints the app's `DATABASE_URL` once, in your terminal: the transaction pooler (port 6543), user `mechaboard_runtime.<project-ref>`, the new password, and `sslmode=verify-full` ("Encrypted connections", below). Paste it straight into Vercel (§7, marked **Sensitive**) and nowhere else; it is not shown again. It then logs in through the pooler, as the app will, over verified TLS, and says `Checked: the transaction pooler took it`. Supavisor may keep a role's old credentials for a moment: if it says `did not accept it yet`, the password is set and the address it printed is the right one; try the deployment a few minutes later, and do not run it again meanwhile: repeated failed logins can get your address banned (Supabase → **Database → Network bans**, where a ban can be lifted). It tries three times, 15 seconds apart, for that reason. Running it again makes another password and the old one stops working at once: every deployment that has the old `DATABASE_URL`, production's included, cannot reach the database until Vercel has the new value and it is redeployed. Only rotate it on purpose, with the new value ready to paste.

### Encrypted connections

Every connection to the hosted project is encrypted, and verifies the server: its certificate must chain to Supabase's root and name the host connected to (`verify-full`), so neither eavesdropping nor a server in the middle works. The code adds this for any host but this machine's (`src/lib/db-tls.mjs`, `tests/unit/db-tls.test.ts`); an address needs no TLS words, and one that asks for less (`sslmode=disable`, `require`, `no-verify`, `sslrootcert=…`, `uselibpqcompat` and the like) is refused before it connects: node-postgres would let those words replace the verification. `sslmode=verify-full` is accepted.

- **The running app** (Prisma's pg adapter, `DATABASE_URL`): TLS with Supabase's root, and Node's own host-name check. The first verified connection of each server instance logs `db.tls` with the host and the certificate's issuer.
- **The deploy tools:** `db:check-migrations`, `db:check-rls` and `--runtime-password`'s two connections the same way (the RLS check says `Checking <host> over TLS that verified Supabase's certificate and the host name`); Prisma's CLI (`migrate deploy`, `migrate resolve`, `db execute`) with `sslmode=require&sslaccept=strict&sslcert=<the root>` in its address, which `prisma.config.ts` adds: its engine then checks the chain and the host name (without `sslaccept=strict` it accepts any certificate).
- **The root** (`src/lib/supabase-ca.mjs`): Supabase's public "Supabase Root 2021 CA", the one the dashboard's **Project Settings → Database → SSL Configuration → Download certificate** gives (`prod-ca-2021.crt`, the same file for every project), and its re-issue of September 2025, which newer projects' certificates chain to; Supabase's own CLI trusts the same two. They are public certificates, with no key; the test pins their fingerprints. If Supabase ever moves to another root, connections fail: the app's logs show `kind` `TlsConnectionError` (Prisma's pg adapter's name for any TLS failure), the deploy tools `UNABLE_TO_VERIFY_LEAF_SIGNATURE` or Prisma's `P1011`. Add the new root from the dashboard to that file, through a pull request.
- **This machine** (`localhost`, `127.0.0.1`): no TLS. The local stack and the test database listen on this machine only, so nothing travels over a network, and neither has a certificate anything could verify.

#### When Supabase rotates its root

`tests/unit/db-tls.test.ts` fails 90 days before either committed root expires (the 2021 one ends on 26 April 2031): that is the reminder to fetch Supabase's next one. A rotation before then shows as:

- **The app:** every page that reads the database fails; Vercel → **Logs** shows `action.failed` lines with `kind` `TlsConnectionError`, and no new `db.tls` line. Sentry's `Errores de producción` email for the new issue (§11) is usually the first sign: every error the database's TLS caused carries the tag `failure` = `db.tls`, so **Issues** finds them all with `failure:db.tls` (`tests/unit/sentry-transport.test.ts` makes one with the app's own client).
- **The deploy:** `pnpm db:deploy:hosted` stops at its first step with the same codes, or Prisma's `P1011`, before anything is applied.

To update:

1. Supabase → **Project Settings → Database → SSL Configuration → Download certificate**.
2. Add the new PEM to `SUPABASE_CA` in `src/lib/supabase-ca.mjs`, beside the current ones (deployments still on the old root keep working), and its fingerprint to `tests/unit/db-tls.test.ts` (`openssl x509 -in <file> -noout -fingerprint -sha256`).
3. Through a pull request: its preview's **Logs** show a `db.tls` line with the new issuer. Merge, check production's the same way, and that `pnpm db:deploy:hosted` connects.
4. Drop an old root only once Supabase no longer serves it.

### Deleting an account

An account is its Auth user and its profile together, and neither exists without the other (`docs/tenancy.md`, "Accounts"). There is one way to delete one by hand: Supabase → **SQL Editor**, with the address the person signs in with:

```sql
select app.delete_account('<correo>');
```

It answers `deleted <correo> (<id>): its Auth user and its profile, <n> memberships`. In one transaction it deletes the person's memberships, each the way any member leaves (the shop keeps its owner, and its Equipo history says «MechaBoard quitó del taller a alguien que ya no está»), their profile, their Administración listing if they had one, their Auth user with everything Auth keeps that follows it (identities, sessions, refresh tokens, factors), and Auth's log of them (`app.forget_auth_log`, "Accounts without a shop" in `docs/tenancy.md`), so `/privacidad`'s promise holds. An account that never gave its name (only an address) goes the same way. It refuses, deleting nothing:

- **A shop's only owner:** `delete_account: <correo> is the only owner of «<taller>» (<id>). Make another member an owner first…` (`MB001`). The owner names another owner in Ajustes → Equipo, then you run it again. Nothing deletes a shop yet (`docs/later.md`).
- **An address with no account** (`P0002`), or one that two accounts share (`P0003`: a profile whose stored address differs from its Auth user's; send Claude the line).

Only the database's owner (`postgres`, as the SQL editor connects) may run it: no role of the app's, and neither `anon` nor `authenticated` (`tests/db/accounts.test.ts`).

From the dashboard anyway, the database keeps both halves together: **Authentication → Users → Delete user** deletes the profile, its memberships and Auth's log with it (the Auth user's link in `app.accounts` goes with it, and the link's trigger takes the profile); **Table Editor → profiles**, deleting a row deletes its Auth user the same way. For a shop's only owner either is refused whole: the dashboard says `Database error deleting user` (or shows the error), **Logs → Postgres** shows `last_owner`, and nothing is deleted. Prefer the function: it says why, and only it forgets Auth's log of an account that has no profile.

### Moving production to the runtime role (R4)

Once, for the change that moved the app off the owner's connection. Production and the previews share the database, so each step keeps production working; check it before the next one.

1. **The roles, before merging.** From `r4-runtime-role`, in PowerShell: `pnpm db:deploy:hosted`. It ends with `db:check-rls: app_user is safe…, and so are app_self, app_pilot and app_onboarding; mechaboard_runtime holds nothing…`. Production keeps working: it still logs in as the owner, which may still switch to the contexts' roles, and nothing it uses was taken away. Check: production's sign-in, the shop's page, the team page. If the deploy stops, it applied nothing (the migrations' check comes first; the bootstrap is one transaction): read its line, and tell Claude. From here on, deploy only from `r4-runtime-role`, then `main` once it is merged: `main`'s deploy, from before R4, has no check that would stop it, and would take back R4's grants ("Deploy forward only", above).
2. **The password.** `pnpm db:deploy:hosted --runtime-password` (above). Copy the `DATABASE_URL` it prints for the next two steps; keep the current (owner's) production value in your password manager for step 4's way back.
3. **This branch's previews only.** Vercel → **Settings → Environment Variables** → **Add**: `DATABASE_URL`, environment **Preview**, branch `r4-runtime-role`, the value from step 2, **Sensitive**. Then **Deployments** → the branch's latest → **Redeploy**. Check on that preview: a code sign-in, choosing a shop, the team page and its history, creating a shop with a test account, accepting an invitation in another browser, the pilot form; and **Logs** shows no `action.failed`. Way back: delete that branch's value and redeploy; it uses the shared Preview value again.
4. **Production, in two moves.** First merge the PR, with Production's `DATABASE_URL` still the owner's: R4's code runs on it too until step 5. Check, once production's deployment is **Ready**: the same as step 3, on `https://www.mechaboard.com`. Then edit Production's `DATABASE_URL` to the value from step 2 and **Redeploy** production's latest deployment: it now logs in as `mechaboard_runtime`. Check the same again. Then set the shared Preview `DATABASE_URL` to the same value and delete step 3's branch value. (The other order, the variable first, would make any production deploy of `main`'s older code in between, a redeploy or another merge, log in as a role that code cannot use.) Way back: set Production's `DATABASE_URL` back to the owner's value you kept and redeploy.
5. **The follow-up.** Only once step 4 shows Ready and checked on the runtime role: from `r4-runtime-role-followup`, `pnpm db:deploy:hosted` (it takes away what only the owner's connection needed), then merge it. Its code checks, on Vercel, at its first database access, that its connection logs in as `mechaboard_runtime` and cannot bypass RLS, and refuses the database otherwise (`db.unsafe_connection` in the logs); the check reads `VERCEL_ENV`, so **Settings → Environment Variables → Automatically expose System Environment Variables** stays on. Check: sign in on production after the merge (a page that reads the database, so the check runs), then **Logs**: no such line. Way back: if that line shows, `DATABASE_URL` still names another role: set it to the runtime value and redeploy. From this step on the database only goes forward (an older bootstrap is refused): a fix comes from the follow-up branch, never from an earlier one. And never roll production back (Instant Rollback) past step 4's redeploy: every deployment built before it, R4's merge deployment included, logs in as the owner, which can no longer act as a member.
6. **The owner's password, retired from Vercel.** It was on Vercel until step 4. Supabase → **Project Settings → Database → Reset database password**, then update `DIRECT_URL` in `.env.hosted` with the new one. The app is not affected: it logs in with its own password.

### Moving to encrypted connections (F1-F)

Once, in this order, so nothing that still connects without TLS breaks. Each step keeps production working; check it before the next.

1. **The deploy, from `f1f-hardening`.** In PowerShell, `pnpm db:deploy:hosted` (it also applies F1-F's database changes). Every step now connects over verified TLS: the RLS check's first line ends `over TLS that verified Supabase's certificate and the host name`, and the last line is `db:check-rls: app_user is safe…`. Way back: none needed; a TLS failure stops the first step, which connects before anything is applied. If it stops at `20261130100000_cantons` (`P3018`, naming each shop whose canton is not an official code), set those shops' cantons as its line says, then `--rolled-back` and deploy again ("Deploying", above). Send Claude the line either way.
2. **The app with TLS, on the pull request's preview.** Nothing to set: `DATABASE_URL` stays as it is, the code adds TLS. Check on the preview: a code sign-in, the team page, the pilot form; then Vercel → **Logs**, search `db.tls`: a line with `host` your pooler (`aws-…pooler.supabase.com`) and `issuer` a Supabase CA, and no `UNABLE_TO_VERIFY`, `ERR_TLS_CERT_ALTNAME_INVALID` or `action.failed`. Way back: none needed, production is untouched; send Claude the log line.
3. **Production.** Merge the pull request; once production's deployment shows **Ready**, the same checks on `https://www.mechaboard.com`. Way back: Vercel → **Deployments** → the previous production deployment → **Instant Rollback**: the database changes are additive, and that deployment is after R4's step 4.
4. **Enforce SSL, last.** Supabase → **Project Settings → Database → SSL Configuration → Enforce SSL on incoming connections** → on. It closes every connection without TLS at once, to Postgres and to the pooler (both of its legs); deployments built before step 2 (old previews) stop reaching the database, which is expected. Check: the same as step 3 on production, and Supabase → **Logs → Postgres** shows no `no pg_hba.conf entry … SSL off`. Way back: turn it off; it takes effect at once. While it is on, never Instant Rollback production to a deployment from before step 3: it connects without TLS, and the database refuses it.

How to confirm it is encrypted: the `db.tls` line (the app's connection verified Supabase's certificate for that host), and, after step 4, production working at all: the database refuses any connection without TLS. Supabase's `pg_stat_ssl` view does not show it: through the pooler it shows the pooler's own connection to Postgres.

### F1-J's database changes

One migration and one bootstrap version, both additive, run before the merge. Production's current code works with them: the database refuses what that code refuses first, except an invitation address over 254 characters (no sign-in takes one) and, in the last seconds of an hour, a request the database's clock still counts in an hourly limit and the server's no longer does. That code shows both as the unexpected-error message.

1. **Vercel first.** Production has `APP_EMAIL_FROM` (§2) and an `sb_publishable_…` key ("Turning off the legacy keys", step 1): since F1-J its build stops without either, and Vercel keeps the old deployment.
2. **From `f1j-cierre`, before merging.** In PowerShell, `pnpm db:deploy:hosted`. It applies `20261203100000_field_rules`: each form's limits become its table's rules too (the pilot form; a shop's name and phone; a person's name, phone and stored address; an invitation's address). They hold for every row written from then on, then are checked against the rows already there one by one; a rule some old row breaks stays unvalidated, and the deploy goes on. The bootstrap then makes the shop, membership and name policies check that the person is still a member, holds the hourly limits of invitation emails (20 a shop) and pilot requests (5 an IP hash), refuses an email for an expired invitation, and dates a revocation and a pilot request's consent by the database's clock (`docs/tenancy.md`, "Where each rule is enforced"). The last line is `db:check-rls: …`. Send Claude the output if it stops.
3. **Right after step 2: rules left unvalidated.** An old row that breaks one cannot change at all until it is corrected (accepting or revoking such an invitation fails, for example), so this comes before anything else. Supabase → **SQL Editor**: `select conname, conrelid::regclass from pg_constraint where not convalidated and connamespace = 'public'::regnamespace;` (only our tables: Supabase's own schemas, `realtime.messages` for one, keep unvalidated rules of their own, which are not ours to touch). Nothing listed: done. Otherwise, for each, find the rows that break it (its definition: `select pg_get_constraintdef(oid) from pg_constraint where conname = '<rule>';`), correct them by hand, then `alter table <table> validate constraint <rule>;`. Send Claude the list if you would rather Claude write the queries.
4. **Auth.** `pnpm auth:sync`, then `pnpm auth:sync --apply` if it lists `smtp_max_frequency` (a minute between one address's codes, §6).
5. **Merge**, then on production: a code sign-in, «Otro código» once its minute is up, the pilot form, and an email invitation.

### F1-K's database changes (invitation-only registration)

Two pull requests, expand then contract, because production and the previews share the database ("Deploying", above).

**`f1k-registro` (expand)** adds, and takes nothing production's code uses: three migrations (`20261204100000_shop_invitations`: invitations to open a shop, their emails, `platform_admins` and the admin's log; `20261204110000_code_requests`: the sign-in limit's counts; `20261204120000_privacy_versions`: a pilot request cites only a published notice) and a bootstrap version (the roles `app_guest` and `app_operator`, `app.is_admin()`, the new `app.create_shop(link, name, canton, phone)`, with the old three-argument one kept for production's current code until the contract below drops it, the limits on team links, the end of the owned-shop limit, the daily job's new deletions). Production's current code keeps working: its `/crear-taller` still opens shops with the old function until the merge, though with no owned-shop cap from the deploy on (the database held it, and the deploy ends it), so steps 2 to 4 go together; and it never reaches the new limits but at 30 open team links or 20 new ones an hour, which it shows as the unexpected-error message.

1. **Vercel and Supabase settings first.** No new variable. Auth: `pnpm auth:sync`, then `pnpm auth:sync --apply` if it lists the `mfa_*` settings or `mailer_autoconfirm` (§6; hosted projects have them as wanted already, so it may list nothing).
2. **From `f1k-registro`, before merging:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: … and so are app_self, app_pilot, app_form, app_job, app_guest, app_operator and app_onboarding; … no app role writes platform_admins or admin_events; …`. Then the rules check of F1-J's step 3 (above): `pilot_requests_privacy_version` stays unvalidated only if an old request cites a version that never existed.
3. **The admin grant.** Supabase → **SQL Editor**, once, with the address you sign in with. It needs your profile: if you never signed in to the app, do it now, before the merge, while the name step still makes one for anyone:

   ```sql
   insert into platform_admins (profile_id, note)
   select id, 'Guillermo' from auth.users where email = lower('<su-correo>');
   ```

   One row inserted. No app role can write this table; removing an admin is `delete from platform_admins where profile_id = (select id from auth.users where email = lower('<su-correo>'));`.

4. **Merge** `f1k-registro`, and wait for production's deployment to be **Ready**.
5. **Two factors:** `/admin` → enrol two authenticator apps (§6, "Two factors").
6. **The whole flow:** in Administración, invite yourself to open a test shop at a `+prueba` address (`<su-correo>` with `+prueba` before the `@`), open the email's link in a private window, sign in with the code, Sus datos, Su taller; check Invitaciones (Aceptadas), Talleres and Registro.

**`f1k-registro-followup` (contract)** drops the three-argument `app.create_shop`, which only the code before the merge called, and changes nothing else: a bootstrap version (`20261205100000`), no migration. After it, a shop opens only through the four-argument one, with an invitation. Run it only after step 4's deployment is **Ready**, so no deployed code calls the old one: from that branch, `pnpm db:deploy:hosted`, then merge it. From then on, never roll production back (Instant Rollback) to a deployment from before step 4: its `/crear-taller` calls the dropped function, as do the previews of branches cut before that merge, which share the database (rebase them). Before its deploy, `pnpm db:test:main f1k-registro` from this branch runs `f1k-registro`'s database tests on this schema, and passes whole: none of them calls the old function.

### F1-L's database changes (admin-only accounts, invitation kinds, neutral sign-in)

Two migrations and one bootstrap version, all expand only: they remove nothing production's current code uses, so one pull request, deployed from its branch before the merge.

- **The first migration** (`20261206100000_admin_only`) first stops, changing nothing, if an admin also holds a membership, and its message names the query that finds them; it never deletes one. Then it adds `shop_invitations.kind` (default `new_person`, which is what production's current code writes), lets an existing account's invitation carry no name, and lets a pilot request's IP hash be emptied.
- **The second migration** (`20261206110000_privacy_version_1_7`) lets a pilot request cite `/privacidad`'s version 1.7, keeping every earlier one (production's code cites 1.6 until the merge).
- **The bootstrap** (`20261206100000`) adds the admin-only triggers (`MB025`), the invitation kind's trigger (`MB024`), `app.sign_in_allowed`, `app.team_link_allows`, `app.admin_address_kind`, the one-account form of `app.delete_empty_accounts` (production's call with no argument still works), the daily clearing of a pilot request's IP hash after its hour, and the kind in `app.shop_invitation_offer`'s answer (production's code reads its columns by name).
- **Production's current code on the new schema:** an invitation it writes for an address that already has an account with a profile is now refused (`MB024`, the rule this change brings), and shows as the unexpected-error message until the merge.

1. **Check first.** Supabase → **SQL Editor**: `select a.profile_id, m.shop_id, m.role from platform_admins a join memberships m on m.profile_id = a.profile_id;`. No rows: go on. Rows: take that person out of `platform_admins`, or hand the shop to another account (its owner names another owner, then steps down), and check again.
2. **From `f1l-admin`, before merging:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: …`. If it stops at `20261206100000_admin_only` (`P3018`, `admin_only: N admin(s) also hold a shop membership…`), nothing of it was applied: fix the rows as in step 1, then `pnpm db:deploy:hosted --rolled-back 20261206100000_admin_only` and deploy again ("Deploying", above). Send Claude the line either way.
3. **Auth:** nothing changes (`pnpm auth:sync` lists nothing).
4. **Merge**, then on production: your own sign-in goes straight to the app's code; an address with no account reaches the code page and gets no email; a known one gets its code; «Invitarle a otro taller» from Talleres; Registro shows each address in full.

### F1-M's database changes (Auth's hook, retention, the minute between codes)

Two migrations and one bootstrap version, all expand only: nothing production's current code uses is removed, so one pull request, deployed from its branch before the merge, in the order below. The order matters: Auth's hook enabled before its function exists refuses every sign-up.

- **The first migration** (`20261207100000_signup_allowances`) adds `signup_allowances`: a team link's ten-minute sign-up allowance, hashes only (`docs/tenancy.md`, "Sign-in codes").
- **The second** (`20261207110000_privacy_version_1_8`) lets a pilot request cite `/privacidad`'s version 1.8 (production's code cites 1.7 until the merge).
- **The bootstrap** (`20261207100000`) adds `app.before_user_created(event)`, Auth's Before User Created hook, which only `supabase_auth_admin` runs (`db:check-rls` now holds it to that); `app.allow_signup` for `app_guest`; the daily job's `app.delete_abandoned_accounts()`, `app.prune_auth_log()` and `app.forget_auth_log()`, with `app.delete_empty_accounts` now forgetting Auth's log too (§13); a resend's link live from the moment its email row is written (`invitation_emails_log`, `shop_invitation_emails_log`); and the minute between two codes for one address (`code_requests_guard`, `MB026`; `app.code_requests_since` gains a third column).
- **Production's current code on the new schema:** a second code asked for one address within a minute is refused by the database, and production's code does not know `MB026` yet, so until the merge that request fails with the generic error and a Sentry event instead of the minute's message (the back button and «Enviarme un código» again, or a second tab); merge soon after step 3; a resend's new link works from the moment its row is written instead of once its email is out, which changes nothing that code does. The hook is off until step 2, so nothing else changes.

1. **From `f1m-cierre`, before merging:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: …`. Send Claude the line.
2. **Enable the hook, only after step 1 succeeded:** `pnpm auth:sync` lists `hook_before_user_created_enabled` and `hook_before_user_created_uri` (`pg-functions://postgres/app/before_user_created`, from `supabase/auth/config.json`); `pnpm auth:sync --apply` writes them and checks the answer. If the Management API refuses those two fields (the sync prints the server's answer), set it in the dashboard instead: **Authentication → Hooks** → **Add hook** → **Before User Created** → **Postgres**, schema `app`, function `before_user_created`, then **Enable hook**.
3. **Verify**, in this order: your own code sign-in still works; from PowerShell, a sign-up with no invitation is refused and makes no account (`curl.exe -i -X POST "https://<project-ref>.supabase.co/auth/v1/otp" -H "apikey: <publishable key>" -H "Content-Type: application/json" -d '{\"email\":\"nadie@example.com\",\"create_user\":true}'` answers `403` with `Las cuentas se crean solo por invitación…`, and **Authentication → Users** shows no `nadie@example.com`); an invitation to open a shop, written in Administración for a new address, still opens one with its code.
4. **Merge.**

**Turning the hook off** (if sign-ups break): dashboard **Authentication → Hooks → Before User Created → Disable hook** takes effect at once; then `enabled: false` under `hooks.before_user_created` in `supabase/auth/config.json` and `pnpm auth:sync --apply` through a PR, so the repository says what the project does. With the hook off, the server's own checks still decide who gets a code or a link ("Sign-in codes"); only the public API's gap reopens, and the daily job's 30-day cleanup of accounts with only an address covers what slips through.

### E2's database change (privacy notice 1.9)

One migration, expand only: `20261208100000_privacy_version_1_9` lets a pilot request cite `/privacidad`'s version 1.9 (it names the landing's loader key), keeping every earlier one; production's code cites 1.8 until the merge. No bootstrap version, no Auth change.

1. **From `e2-app`, before merging:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: …`. Send Claude the line if it stops.
2. **Merge**, then on production: the pilot form once (its request cites 1.9).

### E3's database change (privacy notice 1.10)

One migration, expand only: `20261209100000_privacy_version_1_10` lets a pilot request cite `/privacidad`'s version 1.10 (the landing's loader no longer keeps anything in the browser, so its note is gone), keeping every earlier one; production's code cites 1.9 until the merge. No bootstrap version, no Auth change.

1. **From `e3-admin`, before merging:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: …`. Send Claude the line if it stops.
2. **Merge**, then on production: the pilot form once (its request cites 1.10).

### F2-B's database changes (customers, vehicles, the catalog, profiles through a function)

Two migrations and one bootstrap version, all expand only: nothing production's current code uses is removed (`app_self` keeps its own `INSERT` on `profiles` until F2-C, the two steps above), so one pull request, deployed from its branch before the merge.

- **The first migration** (`20261210100000_customers_vehicles`) adds the shop tables `customers`, `vehicles`, `vehicle_owners` and `customer_events`, the global catalog `vehicle_makes` and `vehicle_models`, and `vehicle_catalog_misses` (`docs/f2.md`, "The data model"). New tables only: it checks no existing row.
- **The second** (`20261210110000_vehicle_catalog`) loads the catalog (`docs/f2.md`, "The catalog").
- **The bootstrap** (`20261210100000`) adds those tables' grants, policies, guard and log triggers, the normalization functions, `app.customer_contacts` and `app.customer_conflicts` for `app_user`, and `app.create_profile` for `app_self` (owned by `app_onboarding`); `db:check-rls` now also holds customers' contact columns and the new read-only tables.
- **Production's current code on the new schema:** works as before; nothing reaches the new tables until the merge. After the merge, the name step and Google's callback create a profile through `app.create_profile`, which only the deploy adds: deploy first, then merge.

1. **From `f2b-datos`, before merging:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: …`. Send Claude the line if it stops.
2. **Merge**, then on production, once Vercel shows **Ready**, each way a new person gets a profile, each in a private window with an address that has no account yet:
   - a team link from Equipo, signed in with the emailed code: it asks the name and joins the shop;
   - another team link, with «Continuar con Google» and a Google account never used here: the same;
   - an invitation by email from Equipo: open its link, enter the code, and close the window when it asks the name; then sign in at `/entrar` with that address: `/sin-taller` shows the invitation, asks the name and joins;
   - a shop invitation from Administración: its link asks the name at `/registro` and opens the shop.

   If one of them stops, send Claude the screen and the time.

### F2-C's database changes (customer search, an account's two halves)

Two migrations and one bootstrap version, all expand only: nothing production's current code uses is removed, so one pull request (`f2c-busqueda`), deployed from its branch before the merge. The profile function's second step is a separate follow-up after it (`f2b-datos-followup`, below).

- **The first migration** (`20261211100000_customer_search`) enables `pg_trgm` and `unaccent` in schema `extensions` (it stops, changing nothing, if either is already enabled in another schema, and names it), and adds the search columns and their indexes (`docs/f2.md`, R11). New columns only: it checks no existing row.
- **The second** (`20261211110000_account_halves`) links each profile to its Auth user: the table `app.accounts`, one row per profile, with a foreign key to `auth.users`, `ON DELETE CASCADE` (`docs/tenancy.md`, "Accounts", says why it is a table of its own in schema `app`). It first stops, changing nothing, if any profile has no Auth user, and says to run the query below; it also gives up after 5 seconds waiting for its lock on `auth.users`, which holds sign-ins while it lasts.
- **The bootstrap** (`20261211100000`) fills the search columns on every write and once for the rows already there, adds `app.search_customers` for `app_user`, the triggers that keep the two halves together (a new profile's link, the profile with its Auth user and the Auth user with its profile), `app.delete_account` ("Deleting an account", above), and the 90-day cleanup deleting through the profile. It stops, applying nothing, while any profile has no Auth user, as the migration does.
- **Production's current code on the new schema:** works as before. It makes a profile only through `app.create_profile`, for a signed-in account, whose Auth user exists; nothing calls the search until F2-D. From the deploy on, deleting either half in the dashboard deletes the other. `pnpm db:test:main` does not pass whole here: every one of its failures is a test setup of `main`'s inserting a profile with no Auth user, which the link now refuses (`accounts_id_fkey`); no deployed path does that, and this branch's setups make the Auth user first (`authUser`, `tests/db/support/profiles.ts`).

1. **Accounts with one half only, before anything.** Supabase → **SQL Editor**, this query; it only reads:

   ```sql
   -- Accounts with one half only: read-only (docs/deploy.md §5, "F2-C's database changes").
   select 'profile without Auth user' as half, p.id, p.email, p.created_at,
          null::timestamptz as last_sign_in_at, 'orphan' as state,
          (select string_agg(s.name || ' (' || s.id || ')', ', ' order by s.name)
           from public.memberships m join public.shops s on s.id = m.shop_id
           where m.profile_id = p.id and m.role = 'owner'
             and not exists (select 1 from public.memberships o
                             where o.shop_id = m.shop_id and o.role = 'owner' and o.profile_id <> p.id)) as only_owner_of
   from public.profiles p
   where not exists (select 1 from auth.users u where u.id = p.id)
   union all
   select 'Auth user without profile', u.id, u.email, u.created_at, u.last_sign_in_at,
          case when app.invitation_waits_for(lower(btrim(u.email))) then 'recent: an invitation waits for it'
               when coalesce(u.last_sign_in_at, u.created_at) > now() - interval '30 days'
                 then 'recent: signed in within 30 days'
               else 'orphan' end,
          null
   from auth.users u
   where not exists (select 1 from public.profiles p where p.id = u.id)
   order by half, created_at;
   ```

   No rows: go on. Otherwise, by its `half`:
   - **`profile without Auth user`** (a user deleted in Authentication → Users): `select app.forget_auth_log('<id>', '<correo>');` (Auth's log of them; with the row's `email`, or `null` when it has none), then `delete from public.profiles where id = '<id>';` Its memberships go with it, each in its shop's history as a removal. If `only_owner_of` names a shop, that delete is refused (`last_owner`): the person can no longer sign in to hand it over. Always by the id in brackets, never by the name (two shops may share one):
     - see who else is in it: `select m.profile_id, p.name, m.role from public.memberships m join public.profiles p on p.id = m.profile_id where m.shop_id = '<id del taller>';`
     - make one of them its owner: `update public.memberships set role = 'owner' where shop_id = '<id del taller>' and profile_id = '<su profile_id>';`, then delete the profile as above;
     - or, for a test shop with no one else in it: `delete from public.shops where id = '<id del taller>';` (everything of it goes), then delete the profile.

     The deploy refuses to run while any such profile is left.

   - **`Auth user without profile`**, `orphan`: an account whose profile was deleted by hand, or a sign-up nobody finished. After step 2, `select app.delete_account('<correo>');` (it forgets Auth's log of it too). `recent` ones are usually a sign-up in progress (an invitation's link made the account and the name step has not come yet); one whose profile you deleted by hand shows here too: delete it the same way. The daily job deletes the rest 30 days after their last sign-in.

   Send Claude the rows if you are unsure about one.

2. **From `f2c-busqueda`, before merging:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: …` and counts 28 guard triggers. If it stops at `20261211110000_account_halves` (`P3018`), nothing of it was applied: with `account_halves: N profile(s) have no Auth user`, clean them as in step 1; with `canceling statement due to lock timeout` (it waited over 5 seconds for `auth.users`, rather than hold sign-ins up), nothing to clean. Either way, then `pnpm db:deploy:hosted --rolled-back 20261211110000_account_halves` and deploy again ("Deploying", above). If the bootstrap stops with `bootstrap: N profile(s) have no Auth user` (one deleted in Authentication → Users between a failed run and this one), clean them as in step 1 and deploy again. If it stops at `20261211100000_customer_search` naming an extension in another schema, send Claude the line.
3. **Merge**, and wait for production's deployment to be **Ready**. Then the follow-up below.

### F2-C's follow-up (the profile function's second step)

The pull request from `f2b-datos-followup` takes away what only the code before F2-B needed: `app_self`'s own `INSERT` on `profiles` and its policy `profiles_own_create` (bootstrap `20261212100000`, no migration). Since F2-B every new profile comes from `app.create_profile`, so no deployed code needs them once F2-C's merge is live. Its schema is checked against F2-C's code first (`pnpm db:test:main f2c-busqueda`, "Deploying", above).

1. **Only once F2-C's merge shows Ready on production, and the follow-up holds all of `main`.** A deploy applies its branch's whole `bootstrap.sql`, so a follow-up without a fix `main` got since would undo it, and the bootstrap's version check cannot see that. `git fetch origin`, then `git log --oneline --no-merges origin/f2b-datos-followup..origin/main` must print nothing. If it prints a line, send it to Claude, who merges `main` into the follow-up, gives its bootstrap a newer version and checks it with `pnpm db:test:main`; then this step again.
2. **From `f2b-datos-followup`:** `pnpm db:deploy:hosted`. The last line is `db:check-rls: …`. Send Claude the line if it stops.
3. **Right after, on production:** a team link from Equipo, in a private window with an address that has no account yet, signed in with the emailed code. It asks the name and joins the shop. If it stops, send Claude the screen and the time.
4. **Merge it.**

From this deploy on, never roll production back (Instant Rollback) to a deployment from before F2-B's merge (PR #34): its name step inserts the profile itself, which the database now refuses, so no one invited could finish signing up. Previews of branches cut before that merge share the database: rebase them.

A local database started before F2-C holds the sample people's profiles without Auth users, so it stops at `20261211110000_account_halves`: for the stack, `pnpm local:stop --reset`, then `pnpm local:start` (the sample data comes back, each person with an Auth user); for the test database, `docker rm -f mechaboard-pg` (`pnpm db:test` makes it again).

`pnpm db:seed` loads sample data (Ñ names, fixed ids). Local and test databases only, never production.

## 6. Auth settings

The Auth settings live in `supabase/auth/` and are applied by `pnpm auth:sync`, never by hand in the dashboard. It asks for the project ref, takes the project from `DIRECT_URL` and reads `APP_EMAIL_FROM` (the SMTP sender) and the four `auth:sync` values from `.env.hosted` (§5), never prints a secret, and confirms afterwards that every setting took. It covers:

- the site URL and the redirect allow-list;
- 6-digit email codes that expire in 10 minutes, at most 30 emails an hour, and a minute between one address's codes (`smtp_max_frequency`, the same minute «Otro código» waits; the local stack allows one a second, for the tests);
- SMTP through Resend (`smtp.resend.com:465`, user `resend`), sender "MechaBoard";
- the Spanish code template (colours from the design tokens, name and contact address from `src/lib/brand.ts`, filled by `tools/auth/template.mjs`, which also fills the local stack's copy);
- the Google provider;
- email confirmation on (`confirm_email`, which writes `mailer_autoconfirm` off): an address counts as verified only once its code was typed, and invitations found by address (`docs/tenancy.md`, "Shop invitations") trust it;
- authenticator apps (TOTP) as a second factor, for Administración (`mfa`: enrolment and verification on, at most 10 factors a person; on by default in hosted projects, off in the local CLI's defaults, so `supabase/config.jsonc` turns them on);
- the Before User Created hook (`hooks.before_user_created`: `pg-functions://postgres/app/before_user_created`), by which Auth itself refuses an account with no invitation (`docs/tenancy.md`, "Sign-in codes"). Enable it only once the function is deployed (§5, "F1-M's database changes", which also says how to turn it off).

1. Edit `supabase/auth/config.json`:
   - `site_url`: the production URL, `https://www.mechaboard.com`.
   - `redirect_allow_list`: `http://localhost:3000/**`, `http://127.0.0.1:3000/**`, production (`https://www.mechaboard.com/**`, `https://mechaboard.com/**`) and the previews (`https://mechaboard-*-<vercel-team-slug>.vercel.app/**`: a branch's address, `mechaboard-git-<branch>-…`, and each commit's, `mechaboard-<hash>-…`, which a PR's "View deployment" opens; Google sign-in returns to the address it started from). `<vercel-team-slug>` is your Vercel team's, in its dashboard URL (`vercel.com/<team-slug>`), and the pattern matches only a Vercel project named `mechaboard` (§7.1); the committed one is the current team's. On a first setup, run this section before §7 with what you know, and again once §7 gave you the slug. A change to this file is a commit, through a PR, like any other. No plain-http LAN address: phones test against the branch's Vercel preview (README, "Testing on a phone").
2. `pnpm auth:sync`: dry run; lists each setting that differs (secrets only as "set on apply").
3. `pnpm auth:sync --apply`: writes them and the two secrets, then checks the answer.

### Sign-in emails and their limits

Since F1-K anyone may ask for a code (R2, option B), and every request reaches Auth from our server, so Auth's per-IP limits see one IP for everybody. The app's own limit comes first: 10 codes an hour from one IP, 5 for one address, and a minute between two codes for one address (F1-M), held by the server and the database (`docs/tenancy.md`, "Sign-in codes"). Auth's `max_emails_per_hour` (30 in `supabase/auth/config.json`) is the last line for the whole project: past it nobody gets a code until the hour turns.

- **Once Resend Pro is bought** (§9's checklist), raise `max_emails_per_hour` in `supabase/auth/config.json` (for example to 100), commit it through a PR, and run `pnpm auth:sync`, then `pnpm auth:sync --apply`. With custom SMTP, Supabase lets the project set it; keep it under Resend's own sending limit.
- **No CAPTCHA for now:** Supabase's CAPTCHA (hCaptcha or Turnstile) needs the page's scripts, and signing in works without them (`docs/forms.md`). It stays the next step if the limits above are ever not enough.

### Two factors (Administración)

Administración asks for a code from an authenticator app (amendments 2 and 3): the server checks the session's assurance level, and the database checks it again (`app.is_admin()`, `docs/tenancy.md`, "The platform operator").

- **Enrolling:** signed in as a listed admin, `/admin` sends you to `/admin/seguridad` → «Configurar mi app»: scan the QR (or type the key under it) in an authenticator app on your phone, then type the 6 digits it shows. Then «Agregar otra app» for a backup, for example in a password manager; the page keeps asking for it until there are two. From then on, each new session asks for a code on the way into `/admin` (`/admin/verificar`). To change phones, «Agregar otra app» with the new one, then «Quitar» on the old one in Seguridad (from the account menu); the last app cannot be removed from the app.
- **Recovery** (a lost phone and no backup): Supabase → **Authentication → Users** → the account → **Remove MFA factors** (in the user's details, its danger zone). The account loses its factors, the next visit to `/admin` asks to enrol again, and its sessions keep their assurance level only until they renew. Only the project's owner can do this, from Supabase, never from the app.

## 7. Vercel

1. vercel.com → **Add New… → Project → Import Git Repository**: the GitHub repo (grant the Vercel app access to it). **Project Name:** `mechaboard` (the preview addresses in §6 start with it). **Framework Preset:** Next.js. **Root Directory:** `./`. Build and install commands: the defaults (pnpm comes from `packageManager`). Leave **Environment Variables** empty on this screen: Vercel deploys Production at once, and that first build is meant to fail on the missing variables, so nothing is public before step 4.
2. **Settings → Environment Variables**, each for **Preview** and **Production** (not Development):

   | Variable                               | Value                                                   |
   | -------------------------------------- | ------------------------------------------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`             | §1.4                                                    |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | §1.5                                                    |
   | `DATABASE_URL`                         | §5, "The app's connection" (mark **Sensitive**)         |
   | `RESEND_API_KEY`                       | §2, `mechaboard-app` (mark **Sensitive**)               |
   | `LEAD_NOTIFY_EMAIL`                    | §2.3                                                    |
   | `IP_HASH_SALT`                         | a new random one (`docs/environment.md`); **Sensitive** |
   | `APP_URL`                              | **Production only:** `https://www.mechaboard.com` (§8)  |

   Production also needs `APP_EMAIL_FROM` (§2), Sentry's four (§11), PostHog's key (§12) and `CRON_SECRET` (§13), so set up those sections before the first production deployment that should work. On Preview, Sentry's four and `APP_EMAIL_FROM` are optional. `docs/environment.md`, "On Vercel", lists every variable with its environments, how to make it, and the redeploy each change needs. Never on Vercel: `DIRECT_URL`, `ENABLE_DEV_ROUTES`, `PILOT_FAKE`, `PILOT_FAKE_LOG`, and the `auth:sync` values (`SUPABASE_ACCESS_TOKEN`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `RESEND_SMTP_KEY`). `ENABLE_DEV_ROUTES` and `PILOT_FAKE` are ignored on production, but Preview would honour them.

   A build without the six fails at `next.config.ts` with the list of what is missing; a production build also fails without `APP_URL`, `APP_EMAIL_FROM`, `CRON_SECRET`, Sentry's four, PostHog's key or `NEXT_PUBLIC_VERCEL_ENV=production`, each named `<NAME>: missing, and Vercel Production needs it`, and Vercel keeps the last good deployment. Add them, but redeploy only after step 4.

3. **The function region is in the repo:** `vercel.json` sets `"regions": ["pdx1"]` (Portland, Oregon), next to the database in `us-west-2`, and it overrides **Settings → Functions → Function Regions** (`tests/unit/vercel-config.test.ts`). Vercel's default for a new project is `iad1` (Washington, D.C.): there every page crosses the country to the database, about 63 to 70 ms each way and back (cloudping.co, us-east-1 ↔ us-west-2), and a shop's page waits on at least eight round trips (each database context is `BEGIN`, its settings, the query and `COMMIT`), about half a second, plus a new connection's TLS and login on a cold start. A Supabase project in another region changes `vercel.json`, through a pull request; Hobby allows one region. Check after a deployment: the deployment's summary lists each function in `pdx1`, and every line a function writes carries `"region":"pdx1"`, the region it ran in (`VERCEL_REGION`, `src/server/log.ts`), for example the `job.pilot_retention` line of a cron **Run** (§13, step 4). The proxy's `request.post` lines carry the region the proxy ran in, which may be another (below). The **Region** shown beside a line in **Logs** is not that: it is the edge region that took the request, near whoever sent it, so a cron run's says `iad1` while its function ran in `pdx1`. Vercel's docs place Routing Middleware in every region whatever this setting, and say nothing more for Next's proxy; with asymmetric signing keys (`docs/tenancy.md`, "Shared computers") the proxy verifies a session itself and reaches Auth only to renew one.
4. **Settings → Deployment Protection → Vercel Authentication → All Deployments**, before any production deploy that works. Hobby includes this scope. "Standard Protection" leaves production domains public, so it is not enough. Password Protection is a Pro add-on and is not needed. With **All Deployments**, the custom domain (§8) sits behind the same protection. Then **Deployments → ⋯ → Redeploy**.
5. Until §8 is done, check a deployment on its own address (**Deployments** → the deployment → its `mechaboard-<hash>-<team-slug>.vercel.app` URL), which the allow-list in §6 covers: production's `APP_URL`, its invitation links and a Google sign-in started elsewhere point to `www`, which does not answer yet.
6. The production URL is `https://www.mechaboard.com` (§8). If it changes, update `APP_URL` on Production, `site_url` and the allow-list in `supabase/auth/config.json` and run `pnpm auth:sync --apply` (§6), and the Google origin and authorized domain (§3); then redeploy.

## 8. Domain

The product lives at `https://www.mechaboard.com`. Where the address is shown as text it reads `mechaboard.com`; every link points to `www`. The repo is `MechaBoard` and the Vercel project `mechaboard`. Names set when a service was created and never shown to anyone (a Google Cloud project ID, a key's name) may keep an older name; nothing in the code depends on them. No value below is secret.

| Where                                           | What it holds                                                                                                                                                                                                                                                                                                                                                    | Why                                                                                                                                                                                                                                                  |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel → **Settings → Domains**                 | `www.mechaboard.com` as the production domain; `mechaboard.com` added too, set to redirect (308) to `www`, and the project's own `<project>.vercel.app` set to redirect to `www` too                                                                                                                                                                             | Vercel recommends `www` as the main domain: a `CNAME` lets Vercel move traffic without touching the apex record, and one host keeps sign-in cookies and search on one name                                                                           |
| Vercel → **Settings → Environment Variables**   | `APP_URL=https://www.mechaboard.com` on **Production** only                                                                                                                                                                                                                                                                                                      | Every absolute link the app makes starts there (`src/lib/app-url.ts`); a Production build without it fails. Previews use their branch URL                                                                                                            |
| Hostinger (registrar) → **DNS**                 | Vercel's records (the apex `A` and the `www` `CNAME`, with the values Vercel shows); Resend's receiving `MX` on the apex, the only `MX` there; at most one SPF `TXT` on the apex (a second one breaks both); DMARC `TXT` at `_dmarc` (start with `v=DMARC1; p=none;`); Resend's sending records: `MX` and SPF `TXT` on `send`, DKIM `TXT` at `resend._domainkey` | Hostinger serves the domain's DNS; each service below asks for its own records                                                                                                                                                                       |
| Resend → **Domains**                            | `mechaboard.com`, verified, with receiving on (its `MX` at the apex)                                                                                                                                                                                                                                                                                             | Sends every email: the app's (from `APP_EMAIL_FROM`) and Supabase Auth's codes (SMTP, same address), signed for the domain, so they reach any inbox. Receives the mail for `contacto@`                                                               |
| Resend → **Inboxes** (private beta)             | `contacto@<domain>`: mail to it arrives, is kept and is answered there. While Inboxes is in beta, access is requested on Resend's Inboxes page; sending and sign-in do not depend on it                                                                                                                                                                          | The public contact (the site, `/privacidad`, the `Reply-To` of the app's emails) without a personal address. Received mail counts against the same quota as sent mail: 100 a day on the free plan, shared with the sign-in codes and the invitations |
| Google Cloud → **Google Auth Platform**         | **Branding:** app name `MechaBoard`, home page `https://www.mechaboard.com`, privacy policy `https://www.mechaboard.com/privacidad`, authorized domain `mechaboard.com`. **Clients:** JavaScript origin `https://www.mechaboard.com`                                                                                                                             | Google shows the name and the domain on its consent screen, and only for listed domains                                                                                                                                                              |
| Supabase Auth (`supabase/auth/config.json`, §6) | Site URL `https://www.mechaboard.com`; allow-list with `https://www.mechaboard.com/**` and `https://mechaboard.com/**`, plus localhost and the previews (`mechaboard-*`, branch and commit addresses); SMTP sender `APP_EMAIL_FROM` as "MechaBoard"                                                                                                              | Auth returns only to listed addresses; the codes come from the same sender as every other email                                                                                                                                                      |

The sender's name comes from `src/lib/brand.ts`, never from `APP_EMAIL_FROM` (a bare address on `mechaboard.com`). After any change in `supabase/auth/`, run `pnpm auth:sync` (dry run), then `pnpm auth:sync --apply`.

## 9. Checklist

- [ ] Supabase project in West US (Oregon), Postgres 17; database password in a password manager.
- [ ] Supabase signs with an ECC key; the legacy API keys are deactivated and the HS256 secret revoked (§1, "Turning off the legacy keys").
- [ ] Two Resend keys, sending access only: `RESEND_API_KEY` on Vercel, `RESEND_SMTP_KEY` in `.env.hosted`.
- [ ] Google client: origins, redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`, scopes; test users added or the app published.
- [ ] Scoped Supabase token (Auth Config and Project Settings, read-write) in `.env.hosted` only.
- [ ] `.env.local` holds the local stack's addresses only; the hosted ones are in `.env.hosted`.
- [ ] `pnpm db:deploy:hosted` ends with "db:check-rls: app_user is safe…"; no seed on production.
- [ ] `pnpm db:deploy:hosted --runtime-password` said `Checked: the transaction pooler took it`; Vercel's `DATABASE_URL` is the one it printed (user `mechaboard_runtime.<project-ref>`), never the owner's.
- [ ] `pnpm auth:sync --apply` ends with "Applied: …".
- [ ] Once the app runs on Vercel: Supabase → **Project Settings → Database → SSL Configuration → Enforce SSL on incoming connections** on (§5, "Encrypted connections"); the logs show `db.tls`.
- [ ] Vercel: every variable in `docs/environment.md`, "On Vercel" (the production build names any one missing), none of the forbidden ones; a cron run's `job.pilot_retention` line carries `"region":"pdx1"` (§7, step 3); Vercel Authentication on All Deployments.
- [ ] On the deployed URL: the landing loads, `/design` answers 404 on production, a code sign-in reaches the Resend account's own address, Google sign-in works for a test user.
- [ ] Domain (§8): `mechaboard.com` redirects to `www`; a test email to `contacto@<domain>` arrives in the Resend inbox, and a reply goes out from it. This item stays open until Resend grants Inboxes access; nothing else waits on it.
- [ ] Resend Pro before the pilot: the free plan's 100 emails a day count received mail too, and are shared with the sign-in codes and the invitations.
- [ ] Supabase Pro before the first pilot: the free plan pauses a project after a week without activity, and its 1 GB of Storage holds about 400 receptions with photos (`docs/f2.md`, amendment 7).
- [ ] A lawyer reviews F2's texts before the first pilot with F2: the processing contract, `/privacidad`'s new section on the shops' customers, the customer's notice and the retention periods (`docs/f2.md`, R13 to R16).
- [ ] Sentry (§11): US organization, IP storage off and the geo rule in place, the four variables on Production and Preview (the token **Sensitive**), the alert `Errores de producción`, and production's console test error arrived by email.
- [ ] PostHog (§12): US region, client IP discarded, `NEXT_PUBLIC_POSTHOG_KEY` on Production only, and two page views seen in **Activity** with no cookie or storage in the browser.
- [ ] The daily job (§13): `CRON_SECRET` on Production, **Sensitive**; **Schedules → Cron Jobs** lists `/cron/retencion`; its **Run** answers 200 with a `job.pilot_retention` line; Sentry → **Crons** shows `pilot-retention`, and its alert exists.
- [ ] `.env.local` and `.env.hosted` were never committed; nothing real in any committed file.

## 10. CI and its budget

GitHub Actions minutes are counted: the repo is private, GitHub Pro includes 3,000 Linux minutes a month, and the spending limit is $0, so a month that runs out blocks every job until the next cycle. GitHub bills each job rounded up to the whole minute.

What runs (`.github/workflows/ci.yml`, guarded by `tests/unit/ci-workflow.test.ts`):

- **Once per change.** A pull request's pushes run CI once each (`pull_request`); `main` runs it again after a merge (`push`). A newer push to the same pull request cancels the run it replaces; `main`'s runs always finish, since each compares only against its own push. Before, every push to a branch with a PR ran everything twice.
- **Only what the change can affect.** `checks` (format, env, lint, typecheck, knip, unit) always runs. It also decides, with `tools/ci/changed.mjs`, whether the pull request as a whole (against `main`), or the merge on `main`, touches anything but docs, Markdown and `.claude/`. If not, `db`, `e2e` and `auth-e2e` are skipped, and a skipped job reports as passed. A move from code into docs counts as code, and without an answer everything runs.
- **The full e2e set on pull requests** (WebKit, the visual baselines); `main`'s run after a merge uses the fast set.
- **Wording on one engine.** A test whose every assertion is wording (no behavior, layout, focus, accessibility or no-scripts path) carries the tag `@copy`, and every WebKit project in `playwright.config.ts` and `playwright.auth.config.ts` skips it (`grepInvert`); Chromium runs it. Since F1-H3: the «Dueña» wording and the code email's text.
- **The sign-in e2e in three shards** (F2-A). `auth-e2e-shard` runs `playwright.auth.config.ts` as a matrix of three jobs (`--shard=1/3` to `3/3`), each with its own stack, its own build and one worker; `fail-fast` is off, so one shard's failure still lets the others report. Playwright splits by file and project. The required check `auth-e2e` is a job of a few seconds that gathers them: green only when `checks` passed and every shard did, or a docs-only change skipped them; red when any shard failed or timed out, and red in a cancelled run too (`if: always()`), since a required check left skipped would count as passed. So the ruleset (below) keeps its four names. A shard's traces upload as `auth-e2e-traces-<n>`. To change the number of shards, change the matrix's list: the command reads the total from it.
- **Time limits:** `checks` 15, `db` 10, `e2e` 20, each `auth-e2e` shard 20 and the gathering `auth-e2e` 2 minutes. A job that reaches its limit is cancelled and bills the whole time; both e2e jobs list each test as it ends, so the log shows where it stopped.
- **Caches:** the pnpm store (by `pnpm-lock.yaml`), Playwright's browsers and the system packages apt installs for them (`.github/actions/browsers`: by runner image, Playwright's exact version and the browsers named; WebKit's packages once stalled a run until the job's limit, so the install has 5 minutes and one retry). No Next build cache: every build starts cold (`experimental.turbopackFileSystemCacheForBuild: false` in `next.config.ts`). In E2 a build that restored `main`'s Turbopack cache served the old Tailwind CSS, without a token just added to `globals.css`. Vercel's build cache holds nothing that could go stale either, for the same reason.

What it costs, in minutes billed (each job rounded up), from the jobs' own times. Before: the ten green runs before this change. After: R3-C's own pull requests, #14 and #15 (`checks` 2, `db` 2, `e2e` 13 and 9, `auth-e2e` 9 and 9; the first `e2e` filled the caches under their new keys).

| Change                                 | Before                                      | After                     |
| -------------------------------------- | ------------------------------------------- | ------------------------- |
| A push to a branch with a pull request | ≈ 45 (a push run, ≈ 20, and a PR run, ≈ 25) | 22 to 26                  |
| A pull request that changes only docs  | ≈ 45 a push                                 | 2 a push (`checks` alone) |
| A merge to `main`                      | ≈ 20                                        | ≈ 20 (the fast e2e set)   |

A docs-only push to a pull request that also changes code still runs everything: the checks answer for the whole pull request's head, and a skip would report as passed a head that was never tested. Since F1-H2 the sign-in e2e is larger (about 136 tests), and both e2e sets grew in F1-I: PR #23's last run took `checks` 2, `db` 2, `e2e` 17 and `auth-e2e` 22 minutes, so a code push costs about 43, and its merge's run on `main` took 34 (the fast e2e set, 10). 3,000 minutes then hold about 69 code pushes, or about 61 with a merge every 6 pushes (6 × 43 + 34 = 292 minutes for each 6).

By E4 the sign-in e2e was the bottleneck: PR #32's run took 30 minutes from start to end, `auth-e2e` alone 27.6 (about 23 of them the tests, on one worker; the rest the browsers, the stack's start and the build), `e2e` 11.3, `checks` 2.4 and `db` 2.3, billed 3 + 28 + 12 + 3 = 46 minutes; its merge's run on `main` took 32.5 minutes and billed 45. In three shards (F2-A) each shard carries its own fixed 4 to 5 minutes (browsers, stack, build) and about a third of the tests. Measured on PR #33, which brought them: its last run took about 16 minutes from start to end and billed 3 (`checks`) + 3 (`db`) + 11 (`e2e`) + 10, 11 and 14 (the shards) + 1 (the gathering job) = 53 minutes a code push; its merge's run on `main` also took about 16 minutes and billed 3 + 3 + 8 (the fast e2e set) + 12, 13 and 13 + 1 = 53. 3,000 minutes then hold about 56 code pushes, or about 48 with a merge every 6 pushes (6 × 53 + 53 = 371 minutes for each 6). Playwright splits by number of tests, not by time, so one shard can run longer than the others; each shard's limit leaves room for that. A fourth shard would save about 2 more minutes of waiting for about 6 more billed; `e2e` is not sharded, since at about 11 minutes it no longer sets the time. Push when a piece of work is done and tested locally, not after every fix.

When GitHub refuses jobs ("recent account payments have failed or your spending limit needs to be increased", every job failing in a second or two with no steps):

1. **Settings → Billing and licensing → Usage**: see what is left this cycle and when it renews.
2. If the payment method failed, fix it there. If the minutes ran out, either wait for the cycle to renew, or raise the Actions spending limit (**Budgets and alerts**) for the rest of the cycle.
3. Rerun the refused runs: `gh run rerun <run-id>` (from `gh run list`), or the **Re-run all jobs** button.

Until CI can run, run the full suite locally (README, "Daily commands") before merging. With `main` protected (below), its required checks fail too, so a merge that cannot wait for the cycle needs the ruleset off for a moment: **Settings → Rules → Rulesets → `main`** → **Enforcement status:** Disabled, merge, then back to Active straight away.

### Protecting `main`

GitHub Pro allows it on a private repo. After this section's PR is merged, Guillermo applies it once:

1. GitHub → the repo → **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. **Ruleset name:** `main`. **Enforcement status:** Active. **Bypass list:** empty.
3. **Target branches → Add target → Include default branch** (`main`).
4. Tick **Restrict deletions** and **Block force pushes**.
5. Tick **Require a pull request before merging**. **Required approvals:** 0: Guillermo merges his own PRs.
6. Tick **Require status checks to pass**, leave **Require branches to be up to date before merging** off, and add the checks by name, from GitHub Actions. Required checks: `checks`, `db`, `e2e`, `auth-e2e`.
7. **Create.**

Each required check always reports: `checks` runs on every change, `db` and `e2e` report as passed when a docs-only change skips them, and `auth-e2e` is the job that gathers the sign-in shards (above), which runs whatever they did. The shards' own checks (`auth-e2e shard 1` to `3`) are not required: `auth-e2e` answers for them, so the ruleset needs no change when the number of shards does. "Up to date before merging" stays off because it would rerun CI on every open pull request after each merge, for minutes and nothing more: CI runs again on `main` after the merge. Vercel's and CodeRabbit's checks are not required: they run outside these minutes and can be skipped or rate-limited without anything being wrong.

## 11. Sentry (errors)

What it receives: errors only, from the server (pages, server actions, the proxy) and the browser. Each one carries the 6-character id the person sees (tag `error_id`) or Next's digest (`digest`), the log's event name (`event`, e.g. `action.failed`), the person's profile id as the user and the shop's id as the tag `shop`. Never a request body, cookie, header, query string or IP, and every text goes through the logs' scrubber first (emails, phones, codes, tokens, IPs: `src/lib/scrub.ts`, `src/lib/monitoring.ts`). No session replay, no tracing, no profiling, no sessions. The browser posts its reports to the app's own `/senal/errores`, which forwards the envelope alone, and only for this project's DSN (`src/app/senal/errores/route.ts`): Sentry never sees the person's IP, cookies, browser or the page they came from, and ad blockers aimed at Sentry's domain do not stop it. It runs only on Vercel's production and preview deployments (the event's `environment` tells them apart), and only with `NEXT_PUBLIC_SENTRY_DSN`: off locally, in CI, and on any deployment without it.

1. **Account.** sentry.io → sign up. In **Create a New Organization**, **Data Storage Location: United States of America (US)**; it cannot be changed later (another region means a new organization). The plan is Developer (free).
2. **Project.** **Projects → Create Project**, platform **Next.js**, name `mechaboard`. Skip its setup wizard: the code is in the repo.
3. **Privacy, before the first event.** **Organization Settings → Security & Privacy**: turn on the setting that prevents storing IP addresses, and keep data scrubbing on with its defaults. Then, under **Advanced Data Scrubbing**, add the rule `[Remove] [Anything] from [$user.geo.**]`: Sentry derives a location from the sender's address even when it stores no IP. The app already tells Sentry not to infer the IP; these two settings are the second lock.
4. **The DSN.** **Project Settings → Client Keys (DSN)**: copy it.
5. **The token.** **Settings → Organization Tokens → Create New Token** (name `vercel-sourcemaps`). It only uploads source maps and creates releases; copy it once.
6. **Vercel → Settings → Environment Variables**, each on **Production** and **Preview**:

   | Variable                 | Value                        |
   | ------------------------ | ---------------------------- |
   | `NEXT_PUBLIC_SENTRY_DSN` | step 4                       |
   | `SENTRY_AUTH_TOKEN`      | step 5, marked **Sensitive** |
   | `SENTRY_ORG`             | the organization's slug      |
   | `SENTRY_PROJECT`         | `mechaboard`                 |

   **Automatically expose System Environment Variables** stays on: the browser learns its environment from `NEXT_PUBLIC_VERCEL_ENV`. None of the four goes in `.env.local` or CI. Then **Redeploy**. Each build uploads its source maps (the build log says so) and deletes the browser's from the output, so `https://<deployment>/_next/static/chunks/<file>.js.map` answers 404 while Sentry's stack traces show `src/…` lines. Without the token the build uploads nothing and still serves no map.

7. **Free plan (Developer), as of 30 November 2026:** one user, 5,000 errors a month, a 30-day lookback, alerts by email only (Slack and the like need a paid plan). Past the month's errors Sentry drops new ones until it renews; **Stats** shows the usage.
8. **How to check it.** On a preview, open the browser's console and run `setTimeout(() => { throw new Error("Prueba de Sentry") })`. The **Network** tab shows it posted to `/senal/errores`, answered with a 200. Within a minute, **Issues** shows it with `environment` `preview`, the user only as an id (signed in) and no IP; no email, since the alert watches production only. Production works the same way: run it there once too, and step 9's alert emails it; then **Resolve** the issue.
9. **Alerts.** Two exist, each emailing Guillermo (his **User Settings → Notifications** keep email on for issue alerts):

   | Name                    | Source                                                        | When                                                                                              |
   | ----------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
   | `Errores de producción` | every issue of project `mechaboard`, environment `production` | "A new issue is created", or "The issue changes state from resolved to unresolved" (it regresses) |
   | `Borrado diario`        | the cron monitor `pilot-retention` (§13, step 5)              | a run missed or failed                                                                            |

   To make `Errores de producción` again: **Monitors → Alerts → Create Alert**, **Source** "Alert on all issues in selected projects" (`mechaboard`), **Environment** `production`, both **When** triggers above, no **If**, **Then** "Notify on preferred channel" → **Member** → yourself.

   So the first event of any failure emails once: an `action.failed`, a browser error, `db.unsafe_connection` (production logs in as a role that could bypass RLS and refuses the database, §5, R4 step 5), `db.tls` (a certificate stopped verifying, §5) or `job.unconfigured` (§13). Later events of the same issue send nothing while it stays open; **Issues** counts them. Once a fix is out, **Resolve** the issue: its next event reopens it and emails again. Previews' errors reach **Issues** (`environment` `preview`) without an email. The four alerts this step listed before F1-J (`Nuevo error`, `Conexión insegura`, `TLS de la base`, `Ráfaga de action.failed`) were never created, and `Errores de producción` covers what they were for: each failure's first event, and its return after a fix. It does not email a burst of an issue that is already open.

   A failed or missed daily run emails twice, at once: its monitor issue is an issue of the project, so `Errores de producción` sends it, and `Borrado diario` sends it too; a run that threw also opens its error's issue, a third email the first time. That is fine for something that fails rarely, and each email says which it is. For one email only, add to `Errores de producción` the **If** "The issue's category is equal to" Error, which leaves monitor issues to `Borrado diario`.

Production's build requires Sentry's four (`PRODUCTION_ONLY`, `src/lib/env.mjs`). To stop sending from production, take them out of that list through a pull request, then delete `NEXT_PUBLIC_SENTRY_DSN` on Vercel and redeploy: nothing is sent. On a preview, deleting it is enough; without `SENTRY_AUTH_TOKEN` a preview's build uploads no source maps.

## 12. PostHog (how the app is used)

What it receives, in production only:

- **From the browser, page views:** the page's address without its query or anything after `#`, with tokens, codes, emails, phones and IP addresses scrubbed (`src/lib/analytics.ts`); the browser's and device's kind, language, time zone and screen size; the site a visitor came from, as its origin only (a page on another site, such as a profile, can name its owner); inside the app, the person's profile id and the shop's id as a group. On a signed-in page PostHog starts already as that person and shop (`bootstrap` with the profile id, the shop registered before the first page view; `src/lib/analytics-browser.ts`, `src/app/(app)/app/Identity.tsx`), the same id the server's events use, so a full load sends one `$pageview` and no `$identify` or `$groupidentify`. Those go out when the person arrives on an open page (signing in, which reaches the shop without a reload: the first page view there is already theirs) or the shop changes without a reload. Signing out loads a new page, so PostHog starts over as nobody; leaving the shop's pages for one outside them, such as `/sin-taller`, forgets the person and the device before the next page view, so a shared computer's next visitor is nobody's; coming back identifies them again. A shop page that shows a notice instead of a shop counts the visit as nobody's.
- **From the server, five events:** `sign_in_completed` (`method`: `code` or `google`), `shop_created`, `invitation_sent` (`via`: `email` or `link`), `invitation_accepted`, and `pilot_form_sent`, which belongs to no person. Each carries the profile id and the shop's id, nothing else (`src/server/analytics.ts`).
- **Never:** an email, a name or a phone; a cookie or anything in the browser's storage (PostHog keeps its ids in the page's memory: on a signed-out page a reload starts a new visitor; on the shop's pages the visitor is the person, by id); session recordings, surveys, heatmaps, clicks or typing, feature flags, or any script loaded from PostHog.
- **Do Not Track and Global Privacy Control:** a browser that sends either is not counted, in the browser or on the server.
- **Through the app's domain:** the browser posts each batch once to `/senal/e`, which `src/app/senal/[...path]/route.ts` relays to PostHog with only the event's bytes and type: PostHog sees Vercel's address, never the person's IP or cookies. Ad blockers aimed at PostHog's own domain do not stop it, and no CSP needs another host.

1. **Account.** posthog.com → sign up, and choose the **US** region there: the region is chosen once, at sign-up.
2. **Project.** The first project, named `MechaBoard` (the free plan has one).
3. **Privacy, before the first event.** **Settings → Project → General → IP data capture configuration → Discard client IP data** on. The relay already sends no visitor's address and every event asks for no location (`$geoip_disable`); this is the second lock.
4. **The key.** **Settings → Project → General → Project API key** (`phc_…`). It is public by design: it can only send events.
5. **Vercel → Settings → Environment Variables:** `NEXT_PUBLIC_POSTHOG_KEY`, environment **Production** only (previews never send), not Sensitive. Then **Redeploy** production: the key is built into the browser's code.
6. **Free plan, as of 30 November 2026:** 1 million events a month, one project, one year of history. Group analytics is a paid add-on: events still carry the shop, but breaking them down by shop in PostHog needs it, and billing starts only when it is turned on in **Billing**. **Billing** also shows the month's usage.
7. **How to check it.** In a normal window (no Do Not Track or Global Privacy Control; Brave sends the latter), open production and visit two pages. Within a minute, PostHog → **Activity** shows two `$pageview` events whose `$current_url` has no query. In the browser, DevTools → **Application** shows no PostHog cookie and nothing under **Local storage** or **Session storage** but the app's own `mechaboard.` key; **Network** shows each batch posted once to `/senal/e`, answered with a 200, with no redirect. Sign in: **Activity** shows `sign_in_completed`, and the person is only an id, with no email. Then reload `/app`: **Network** shows one batch for the load with a single `$pageview` whose `distinct_id` is that id and whose `$groups` has `shop`, and **Activity** shows no new `$identify` or `$groupidentify`.

Production's build requires the key (`PRODUCTION_ONLY`, `src/lib/env.mjs`). To turn PostHog off, take it out of that list through a pull request, then delete `NEXT_PUBLIC_POSTHOG_KEY` on Vercel and redeploy production: the browser downloads none of PostHog and the server sends nothing.

## 13. The daily job (what `/privacidad` promises to delete)

What it does: once a day, each in its own transaction, it deletes every pilot request 12 months after its sender accepted the privacy notice, unless the shop became a client (`docs/tenancy.md`, "Pilot requests' retention"); unused invitations to open a shop 90 days after they expired or were revoked; sign-in code requests past their hour; accounts that hold only an address, 30 days after their last sign-in, unless an invitation waits for them; named accounts with no shop and no open invitation, 90 days after they left their last shop or were made, never an admin's; and Auth's own log past 90 days, with OAuth flow rows past a day, each account's log rows going with the account ("Shop invitations", "Sign-in codes" and "Accounts without a shop" there). Each logs only how many it deleted. Vercel Cron calls `/cron/retencion` on production at `0 9 * * *` (`vercel.json`: 09:00 UTC, 3:00 in Costa Rica), signed with `CRON_SECRET`; the route refuses any other call.

Why Vercel Cron and not Inngest: Inngest calls the app from its own servers, and behind Vercel Authentication on **All Deployments** (§7, step 4) on Hobby it gets through only with Vercel's Protection Bypass for Automation secret. That secret opens every page of every deployment to whoever holds it, so a third party would hold a key to the whole app. Vercel Cron is Vercel calling its own production deployment, with no key to hand out.

1. **The secret.** The PowerShell line in `docs/environment.md`, "On Vercel", copies a new one to the clipboard without showing it; then Vercel → **Settings → Environment Variables** → `CRON_SECRET`, environment **Production** only (crons call production only), marked **Sensitive**. Then **Redeploy** production: a deployment captures `CRON_SECRET` when it is built, so a new or changed value does nothing until the next deployment (Vercel: "Editing `CRON_SECRET` in project settings changes nothing until your next deployment"). Since F1-I a production build stops without it (`CRON_SECRET: missing, and Vercel Production needs it`), so production can no longer ship without the job.
2. **Free plan (Hobby), as of 30 November 2026:** a cron runs at most once a day, somewhere within its hour (09:00 to 09:59 UTC here), only on production, and a failed run is not retried. The next day's run catches up: it deletes everything past its time, not one day's share.
3. **How to check it: Sentry → Crons**, not Vercel's logs. On Hobby, Vercel keeps runtime logs for one hour, so **View Logs** a day later shows nothing whether the job ran or not. Instead, each production run checks in to the Sentry Crons monitor `pilot-retention` (`RETENTION_MONITOR`, `src/server/monitoring.ts`): "in progress" when it starts, then "ok" or "error", sent before the function answers. The first check-in creates the monitor (no setup in Sentry), on `vercel.json`'s schedule in UTC, with a 70-minute margin because Hobby fires anywhere within the hour, and 5 minutes to finish. Only production checks in: local runs, previews and tests don't. Sentry → **Crons** (in the sidebar, under **Monitors** in newer menus) shows one green check-in a day; a missed day (no call reached the route) or a failed one (the job threw) opens an issue tagged `monitor.slug:pilot-retention`, which step 5's alert and §11's `Errores de producción` email. Every Sentry plan includes one cron monitor, and check-ins are counted as monitors, not against the error quota.
4. **Run it on demand, and read the answer.** Vercel → the project → **Schedules → Cron Jobs** (older menus: **Settings → Cron Jobs**) → `/cron/retencion` → **Run**: Vercel calls production as the schedule would (user agent `vercel-cron/1.0`, signed with the deployment's `CRON_SECRET`), and the run's details show the status, the region and its log lines. On production it deletes what is due and checks in to the monitor, like any day's run:

   | Answer | Log line                                                                                                                                                                                                                 | What it means                                                                                                                                                                                                                                                                                                                                                                                                                                       |
   | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | 200    | `job.pilot_retention`, `job.pilot_ip_retention`, `job.shop_invitation_retention`, `job.code_request_retention`, `job.account_cleanup`, `job.abandoned_account_cleanup` and `job.auth_log_retention`, each with `deleted` | The job ran; `{ "deleted": { "pilotRequests": n, "pilotIpHashes": n, "shopInvitations": n, "codeRequests": n, "accounts": n, "abandonedAccounts": n, "authLog": n } }` is all the answer says                                                                                                                                                                                                                                                       |
   | 401    | `job.unconfigured` (error)                                                                                                                                                                                               | The deployment has no `CRON_SECRET`: nothing is deleted. A production build since F1-I cannot get here; an older deployment can: set it and redeploy. Every such run is one Sentry event: the first opens the issue `job.unconfigured` and `Errores de producción` emails it (§11, step 9); later ones add to it, and after **Resolve** the next one reopens it and emails again. The daily check-in never comes either, so `Borrado diario` emails |
   | 401    | `job.refused` (info)                                                                                                                                                                                                     | The call was not signed with this deployment's secret: anyone else's call. Never sent to Sentry, so strangers make no noise there                                                                                                                                                                                                                                                                                                                   |
   | 3xx    | none                                                                                                                                                                                                                     | Something in front of the route redirected it (a domain's redirect, §8, or Vercel's login): Vercel Cron follows no redirect and logs nothing, so the job did not run. The app redirects nothing there (`tests/unit/cron-path.test.ts`)                                                                                                                                                                                                              |
   | 404    | none from the route                                                                                                                                                                                                      | The deployment has no `/cron/retencion` (older than F1-G) or `vercel.json`'s path and the route differ                                                                                                                                                                                                                                                                                                                                              |
   | 500    | Next's error line for the route, and Sentry's issue                                                                                                                                                                      | The job threw (the database, or `app_job` missing because the bootstrap was not deployed): the monitor's check-in says "error", and both alerts email (step 5)                                                                                                                                                                                                                                                                                      |

   A deployment without `CRON_SECRET` also misses its daily check-in, which opens the monitor's issue. Vercel Cron calls the production deployment itself, follows no redirect, and logs nothing for a redirected or cached answer, so nothing in the app stands in front of the route: the proxy does not run on `/cron/` (its matcher), `next.config.ts` redirects nothing there and adds no trailing slash, and every answer carries `cache-control: no-store` (`tests/unit/cron-path.test.ts`, `tests/unit/retention-route.test.ts`). Outside the app, Vercel calls "the production deployment serving your production domain"; the redirects in §8 (`mechaboard.com` and the `.vercel.app` address to `www`) live in Vercel's Domains settings, which no test here can see, so a missed day is them first. Vercel's docs do not say whether a cron call passes Vercel Authentication on **All Deployments**: if the monitor misses its first day, tell Claude; the way out is a daily GitHub Actions run that calls the route with the bypass secret kept as a repository secret (about 30 CI minutes a month, §10). Anyone else's call is refused: `curl -i https://www.mechaboard.com/cron/retencion` answers with Vercel's login or, past it, a 401. Vercel lists the job under the project's **Schedules → Cron Jobs** tab; older guides send you to **Settings → Cron Jobs**, the legacy place.

5. **The alert exists** (created 2 December 2026, after the first run checked in): Sentry → **Alerts**, its source the `pilot-retention` monitor, notifying Guillermo's email. A missed or failed run emails within the hour after 10:10 UTC, together with `Errores de producción` (§11, step 9: why two, and how to keep one). To make it again: Sentry → **Alerts** → **Create Alert**, source the monitor `pilot-retention`, action "Send a notification to" your email; name it `Borrado diario`.
6. **The pilot email's copy.** Each request also reaches `LEAD_NOTIFY_EMAIL` as an email (`src/server/modules/pilot/lead-email.ts`); the job never touches it. `/privacidad` (v1.4) says that copy is deleted once it is no longer needed to contact the shop, or sooner on request, and the email ends with that reminder: delete it from that inbox then (and from Resend → **Emails**, if it still lists it).
7. **When a pilot shop becomes a client.** Supabase → **SQL Editor**: find its request with `select id, shop, consent_at from pilot_requests where shop ilike '%<part of the name>%';`, then `update pilot_requests set client_since = now() where id = '<id>';`. The job keeps it from then on; `client_since = null` gives it back to the job.

To pause it: Vercel → **Schedules → Cron Jobs** (older menus: **Settings → Cron Jobs**) → **Disable Cron Jobs**. Deleting `CRON_SECRET` no longer turns it off, since production's build requires it. A paused job breaks `/privacidad`'s promise, so only for a moment.

### F1-G's database changes

One migration and one bootstrap version, both additive: production's current code works with them, so they run before the merge.

1. **From `f1g-monitoring`, before merging.** In PowerShell, `pnpm db:deploy:hosted`. It applies `20261130120000_pilot_retention`, which first counts the pilot requests whose consent date is in the future (the job could never reach them) and stops, naming how many, before changing anything; then it adds the empty column `client_since`. The bootstrap then adds the role `app_job`, which may only see and delete pilot requests 12 months past their consent and not a client's. The last line is `db:check-rls: … and so are app_self, app_pilot, app_form, app_job and app_onboarding; …`. Production keeps working: nothing it uses changed. If it stops at `20261130120000_pilot_retention` (`P3018`), nothing of it was applied, but Prisma keeps it marked failed and refuses the next deploy: set those requests' `consent_at` to their `created_at` as its line says, then `--rolled-back 20261130120000_pilot_retention` and deploy again ("Deploying", above). Send Claude the line either way.
2. **Merge**, then set `CRON_SECRET` (above), Sentry's variables (§11) and PostHog's key (§12), and redeploy production.
3. **Check:** a code sign-in and the pilot form on production, and step 3 above the next day.

## 14. What each server function carries

`pnpm build`, on Vercel too, ends with `tools/build/check-traces.mjs`. It reads the file list Next writes beside each server function (`.nft.json`) and fails if any function carries a file of the project itself instead of `node_modules` or the build's output. On Vercel a failed check stops that deployment, as a failed build does; production keeps the last good one.

That happens when server code reads a file whose path is built at run time, such as `join(process.cwd(), name)`: Turbopack warns "Dynamic filesystem access causes tracing of the whole project" and copies the whole repository, `public/` included, into every function that imports that module. So the app never reads a `.env` file: only `next.config.ts`, `prisma.config.ts` and the tools do, through `tools/env/files.mjs` (and `tools/hosted/` and `tools/local/` for their own files). When the check fails, the warning above it names the line; remove the read from the app's code rather than silencing it.

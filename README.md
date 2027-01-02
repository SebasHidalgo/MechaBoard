# MechaBoard

Software for small and mid-size auto repair shops in Costa Rica: a public landing with a pilot sign-up form, and the shop app under `/app`.
Next.js 16 on Vercel, Postgres and Auth on Supabase, email through Resend, errors to Sentry, usage to PostHog, a daily job on Vercel Cron.

**All rights reserved.** This repository is public so its code can be read; it has no license. Copying, modifying, distributing or using this code, in whole or in part, needs its owner's written permission. Being public grants only what GitHub's Terms of Service give every user of a public repository: viewing it and forking it on GitHub.

**Reporting a vulnerability.** Please don't open an issue, a pull request or a discussion about it. Report it privately through GitHub: the repository's **Security** tab → **Advisories** → **Report a vulnerability**. Only the maintainer sees the report.

## Prerequisites

- Node 24.
- pnpm 10: `corepack enable` once (Corepack ships with Node 24); pnpm then follows `packageManager` in `package.json`. On Windows, run it from a terminal opened as administrator: it writes pnpm's launcher into Node's folder.
- Docker Desktop, running: the local Supabase stack and the test database.

## Quick start (local services only)

No hosted account or key is needed. Sentry (`NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`), PostHog (`NEXT_PUBLIC_POSTHOG_KEY`) and the daily job (`CRON_SECRET`) stay off without their variables, and Sentry and PostHog off locally even with them; leave all six empty in `.env.local`. A Vercel Production build stops without any of them (`docs/deploy.md` §3, the Production column).

```bash
git clone <repo-url> mechaboard
cd mechaboard
pnpm install
pnpm local:start   # Docker must be running; the first run downloads images for a few minutes
pnpm dev           # http://localhost:3000
```

`pnpm local:start` starts the local Supabase stack (Postgres, Auth, Realtime, Storage for the reception photos, API gateway and Mailpit, on ports 25321, 25322 and 25324), migrates its database like a deploy, loads the sample seed and, only if there is no `.env.local`, writes one with the stack's values and `ENABLE_DEV_ROUTES=1`. An existing `.env.local` keeps every line it has: the stack's addresses it lacks are added at the end, and an address or `auth:sync` secret for the hosted project is named for you to move to `.env.hosted` (`docs/deploy.md` §2.3). The stack is shared by every checkout of this repo on the machine.

Links the app builds (invitations, metadata) start at `APP_URL`, or at `http://localhost:3000` when it is empty; on another port, set `APP_URL` in `.env.local`. Production sets it to `https://www.mechaboard.com` (`docs/deploy.md` §2.13).

Sign in at http://localhost:3000/entrar with an address that has an account with a name, or an open invitation; any other reaches the same code page and gets no code, as in production (`docs/tenancy.md`, "Sign-in codes"). `pnpm local:account <email> "<name>"` makes such an account on the local stack. The 6-digit code arrives in Mailpit at http://127.0.0.1:25324. Google sign-in does not work locally (the local stack has no Google client). The seeded sample shops are not tied to any sign-in; a shop opens only from an invitation (Administración, `docs/tenancy.md`, "The platform operator").

The Supabase CLI publishes the stack's ports on every network interface, and Docker Desktop has no per-project way to change that: on a shared Wi-Fi, other devices can reach the local database (password `postgres`) and Mailpit (sign-in codes). Use it on a trusted network, or block inbound connections to ports 25321–25324 in the Windows firewall (or set Docker Desktop's default bind address to 127.0.0.1). Only sample data lives there.

The stack sends the sign-in code email filled like the hosted one (name, contact address and colours, from `supabase/auth/templates/code.html`); it reads the template when it starts, so after changing it run `pnpm local:stop`, then `pnpm local:start`.

A stack started before F2-I runs without Storage, so the photo step cannot store a photo: run `pnpm local:stop`, then `pnpm local:start`, which keeps the data and adds it.

`pnpm local:stop` stops the stack and keeps its data; `pnpm local:stop --reset` also deletes it, so the next `pnpm local:start` migrates and seeds a fresh database (for a stack whose test rows a new migration refuses).

## Testing on a phone

Phones test against the branch's Vercel preview (https), never against the dev server over the LAN. Plain http over the LAN is not supported: real users only reach the app over https, and Chrome on iOS adds its own handling of plain-http pages (automatic https upgrades) that hangs the shop chooser there while Safari works. The auth e2e plays the phone locally instead (`pnpm auth:e2e`).

To run a single auth spec, deploy the migrations to the stack first (`pnpm auth:e2e` does it; Playwright alone does not), then pick the spec and the browser:

```bash
node tools/auth/local-stack.mjs
pnpm exec playwright test -c playwright.auth.config.ts tests/auth-e2e/team.spec.ts --project=other-device
```

`AUTH_SHOTS=<folder>` saves a screenshot of each step at 390 px. Variables for one run, here and in `docs/deploy.md`, are written `NAME=value pnpm …`, for Git Bash or a macOS or Linux shell.

To check a page before its scripts load, as a slow phone sees it, use Chrome on the Vercel preview or on a local build (`pnpm build`, `pnpm start`): DevTools → **Network request blocking** (⋮ → More tools) → add the pattern `*://*:*/_next/static/*.js*`, tick it, and reload. The scripts stay blocked and the page keeps its styles. Chrome reads these patterns as URL patterns, where a pattern without a port matches only the default one: `*://*/_next/static/*.js*` blocks the scripts on Vercel but nothing on `localhost:3000`, and patterns starting with `/_next/static/chunks/` do not match on Vercel (`tests/unit/block-pattern.test.ts`). The e2e does the same with `**/_next/static/chunks/**/*.js` (`tests/auth-e2e/forms.spec.ts`).

The `/design` visual baselines are Linux-only. After a change to the living guide, regenerate them in Playwright's image (same version as `@playwright/test`); the script copies the repo without `node_modules` and `.env.local`, builds like CI and writes the new baselines into the snapshot folder:

```bash
docker run --rm --ipc=host -v "${PWD}:/src:ro" -v "${PWD}/tests/e2e/visual.spec.ts-snapshots:/out" mcr.microsoft.com/playwright:v1.65.1-noble bash /src/tools/e2e/visual-baseline.sh
```

It runs as written in PowerShell and in macOS or Linux shells. In Git Bash, start it with `MSYS_NO_PATHCONV=1 `, or Git Bash rewrites `/src/…` into a Windows path.

## Troubleshooting

**431 (Request Header Fields Too Large) on `http://localhost:3000`, while the same build works at the computer's LAN address.** A browser keeps cookies per host, not per port: every app ever served on `localhost` shares them, and each request carries them all. Node refuses a request whose headers pass 16 KB, and a form's server action adds its own headers to the cookies. Supabase session cookies of another project (`sb-<project-ref>-auth-token.0`, `.1`…, left from when `pnpm dev` used the hosted project) are deleted by the app on the first page it serves, the landing page included (`src/proxy.ts`; on the landing page it does nothing else, and only when there are such cookies). If even the first page answers 431, clear `localhost`'s cookies in Chrome: DevTools → **Application** → **Storage** → **Cookies** → right-click `http://localhost:3000` → **Clear**. That signs you out of every app on `localhost`.

**`pnpm db:deploy:hosted` or `pnpm auth:sync` says it needs a terminal, under Git Bash.** Git Bash's window (mintty) gives a program no terminal to type the project ref in. Run them from PowerShell.

**`pnpm install` stops with "The following patches were not used: next@…", after upgrading Next.** `patches/` holds one fix to Next, for the version it names. See `docs/realtime.md`, "The address and the scroll", before moving it to the new version or dropping it.

**PowerShell says "running scripts is disabled on this system" for `pnpm`.** Windows' default policy blocks the `pnpm.ps1` launcher. Allow your own and signed scripts once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## Daily commands

| Command                       | What it does                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                    | Dev server on http://localhost:3000                                                                                                                                                                                                                                                                                          |
| `pnpm build`, `pnpm start`    | Production build (it fails if a server function carries the project's own files, `docs/deploy.md` §5.11) and server                                                                                                                                                                                                          |
| `pnpm lint`, `pnpm typecheck` | ESLint; TypeScript                                                                                                                                                                                                                                                                                                           |
| `pnpm format`                 | Prettier (CI runs `pnpm format:check`)                                                                                                                                                                                                                                                                                       |
| `pnpm test`                   | Unit tests (Vitest, `tests/unit`)                                                                                                                                                                                                                                                                                            |
| `pnpm db:test`                | Tenant isolation tests on a local Postgres 17 in Docker (`tests/db`); a container whose database does not answer is recreated                                                                                                                                                                                                |
| `pnpm test <file>`            | One unit test file, e.g. `pnpm test tests/unit/money.test.ts`                                                                                                                                                                                                                                                                |
| `pnpm db:test:file <file>`    | One database test file, on the database the last `pnpm db:test` set up (its container keeps running)                                                                                                                                                                                                                         |
| `pnpm db:test:main [branch]`  | `main`'s database tests (or that branch's) against this branch's schema, on a scratch database of their own (`mechaboard_main`): what a deploy before merging does to that code (`docs/deploy.md` §5.1)                                                                                                                      |
| `pnpm e2e`                    | Playwright (`tests/e2e`); first run: `pnpm exec playwright install chromium webkit`                                                                                                                                                                                                                                          |
| `pnpm auth:e2e`               | Sign-in end to end on the local Supabase stack, a phone as another device that cannot reach localhost (builds into `.next-auth-e2e`, serves on 127.0.0.1)                                                                                                                                                                    |
| `pnpm knip`                   | Unused files, exports and dependencies (must report nothing)                                                                                                                                                                                                                                                                 |
| `pnpm env:check`              | Every variable the code reads is in `src/lib/env.mjs`, `.env.example` and `docs/deploy.md` §3, and the setup the guide lists is complete                                                                                                                                                                                     |
| `pnpm brand:images`           | Redraws the favicon, the phone icons and the share image from the tokens, the fonts and the tagline (`docs/design-system.md`); run it after changing any of them                                                                                                                                                             |
| `pnpm local:start`            | Local Supabase stack, migrated and seeded; writes `.env.local` if missing, or adds the stack's addresses it lacks                                                                                                                                                                                                            |
| `pnpm local:stop`             | Stops the local Supabase stack                                                                                                                                                                                                                                                                                               |
| `pnpm local:account`          | An account with a name on the local stack (`pnpm local:account <email> "<name>"`), so `/entrar` sends it codes                                                                                                                                                                                                               |
| `pnpm db:migrate`             | New migration against the local stack's `DIRECT_URL` (the migrations' check, lockdown, `prisma migrate dev`, the vehicle catalog, bootstrap, RLS check)                                                                                                                                                                      |
| `pnpm db:deploy`              | Applies migrations to the local stack's `DIRECT_URL` (the migrations' check, lockdown, the migrations each in one transaction, the vehicle catalog, bootstrap, RLS check) ; refuses any other host                                                                                                                           |
| `pnpm db:deploy:hosted`       | The same against the hosted database, from `.env.hosted`, after you type the project ref, in PowerShell; `--rolled-back <migration>` unlocks a migration that ran outside a transaction and failed; `--runtime-password` gives the app's role a new password and shows its `DATABASE_URL` once (`docs/deploy.md` §2.4, §2.5) |
| `pnpm db:catalog`             | Loads `prisma/catalog/catalog.json` into the local stack, forward only (`prisma/catalog/versions.txt`), a step of `db:deploy`; refuses any other host (`docs/f2.md`, "The catalog")                                                                                                                                          |
| `pnpm catalog:fetch`          | Downloads the vehicle catalog's public sources (Wikidata, NHTSA vPIC) into `data.local/catalog` (gitignored): data only, never run                                                                                                                                                                                           |
| `pnpm catalog:search`         | Asks Wikidata, by exact label, for each catalog name no source confirms yet, into the same folder; run between two builds                                                                                                                                                                                                    |
| `pnpm catalog:build`          | Writes `prisma/catalog/catalog.json` from F2-B's seed, `tools/catalog/curated` and the downloads, and a report of what the sources say in `data.local/catalog/report.md`                                                                                                                                                     |
| `pnpm db:seed`                | Sample data into the local stack; refuses any other host                                                                                                                                                                                                                                                                     |
| `pnpm auth:sync`              | Diffs `supabase/auth/` against the hosted Auth settings, from `.env.hosted` after you type the project ref; `--apply` writes them                                                                                                                                                                                            |

**Database suites side by side.** Several database suites may run at once on the test server, each on a database of its own (`TEST_DATABASE_URL`; `pnpm db:test:main` is one). Roles, who may switch to them, their passwords and the list of databases belong to the server, though, not to one database, so a suite that changes them changes them under every other. Each file therefore waits its turn first (`tools/db/server-turn.mjs`): the ones listed in `tests/db/support/alone.ts`, and the deploy that prepares a test database, run while no other suite does; the rest run beside each other. `tests/unit/server-turn.test.ts` fails when a file that changes them is not on that list.

Run Vitest through these scripts, not `pnpm exec vitest`. On Windows, from a working directory with a lowercase drive letter (VS Code's terminal opens in `c:`), Vitest loads its runner under two file URLs (`c:` and `C:`) and every test fails with `Cannot read properties of undefined (reading 'config')`; pnpm starts scripts from `C:`.

## Docs

- [docs/deploy.md](docs/deploy.md): in Spanish, bringing everything up from zero in order (accounts, Supabase, DNS, Resend, Google, Vercel, Sentry, PostHog, GitHub, the first admin), every environment variable in one table, and the everyday procedures.
- [docs/tenancy.md](docs/tenancy.md): how shop data stays isolated, and every context the app runs in.
- [docs/later.md](docs/later.md): what F1 left to later phases, and why.
- [docs/f2.md](docs/f2.md): F2's source of truth: its decisions, data model and the checklist every F2 prompt updates.
- [docs/f3.md](docs/f3.md): F3's source of truth: the work orders' decisions, their moves and data model, the plan and its checklist.
- [docs/processing-contract.md](docs/processing-contract.md): the draft contract between each shop and MechaBoard about its customers' data, in Spanish, for the lawyer.
- [docs/forms.md](docs/forms.md): why no form sends the same thing twice: a redirect after posting, and one-time tokens.
- [docs/realtime.md](docs/realtime.md): live updates: how a change reaches only the shop's screens that may hear it, what's live, and the rules for a new live screen.
- [docs/design-system.md](docs/design-system.md): tokens and UI rules.

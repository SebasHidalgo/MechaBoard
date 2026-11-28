# MechaBoard

Software for small and mid-size auto repair shops in Costa Rica: a public landing with a pilot sign-up form, and the shop app under `/app`.
Next.js 16 on Vercel, Postgres and Auth on Supabase, email through Resend.

## Prerequisites

- Node 24.
- pnpm 10: `corepack enable` once (Corepack ships with Node 24); pnpm then follows `packageManager` in `package.json`.
- Docker Desktop, running: the local Supabase stack and the test database.
- Blender only to rebuild the 3D brake model (`pnpm brake:build`).

## Quick start (local services only)

No hosted account or key is needed.

```bash
git clone <repo-url> mechaboard
cd mechaboard
pnpm install
pnpm local:start   # Docker must be running; the first run downloads images for a few minutes
pnpm dev           # http://localhost:3000
```

`pnpm local:start` starts the local Supabase stack (Postgres, Auth, API gateway and Mailpit, on ports 41321, 41322 and 41324), migrates its database like a deploy, loads the sample seed and, only if there is no `.env.local`, writes one with the stack's values and `ENABLE_DEV_ROUTES=1`. An existing `.env.local` keeps every line it has: the stack's addresses it lacks are added at the end, and an address or `auth:sync` secret for the hosted project is named for you to move to `.env.hosted` (`docs/environment.md`). The stack is shared by every checkout of this repo on the machine.

Links the app builds (invitations, metadata) start at `APP_URL`, or at `http://localhost:3000` when it is empty; on another port, set `APP_URL` in `.env.local`. Production sets it to `https://www.mechaboard.com` (`docs/deploy.md`, "Domain").

Sign in at http://localhost:3000/entrar with any email address; the 6-digit code arrives in Mailpit at http://127.0.0.1:41324. Google sign-in does not work locally (the local stack has no Google client). The seeded sample shops are not tied to any sign-in; signing in leads you to create your own shop.

The Supabase CLI publishes the stack's ports on every network interface, and Docker Desktop has no per-project way to change that: on a shared Wi-Fi, other devices can reach the local database (password `postgres`) and Mailpit (sign-in codes). Use it on a trusted network, or block inbound connections to ports 41321–41324 in the Windows firewall (or set Docker Desktop's default bind address to 127.0.0.1). Only sample data lives there.

The stack sends the sign-in code email filled like the hosted one (name, contact address and colours, from `supabase/auth/templates/code.html`); it reads the template when it starts, so after changing it run `pnpm local:stop`, then `pnpm local:start`.

`pnpm local:stop` stops the stack and keeps its data; `pnpm local:stop --reset` also deletes it, so the next `pnpm local:start` migrates and seeds a fresh database (for a stack whose test rows a new migration refuses).

## Testing on a phone

Phones test against the branch's Vercel preview (https), never against the dev server over the LAN. Plain http over the LAN is not supported: real users only reach the app over https, and Chrome on iOS adds its own handling of plain-http pages (automatic https upgrades) that hangs the shop chooser there while Safari works. The auth e2e plays the phone locally instead (`pnpm auth:e2e`).

To run a single auth spec, deploy the migrations to the stack first (`pnpm auth:e2e` does it; Playwright alone does not), then pick the spec and the browser:

```bash
node tools/auth/local-stack.mjs
pnpm exec playwright test -c playwright.auth.config.ts tests/auth-e2e/team.spec.ts --project=other-device
```

`AUTH_SHOTS=<folder>` saves a screenshot of each step at 390 px.

To check a page before its scripts load, as a slow phone sees it, use the Vercel preview in Chrome: DevTools → **Network request blocking** (⋮ → More tools) → add the pattern `*://*/_next/static/*.js*`, tick it, and reload. The scripts stay blocked and the page keeps its styles. Patterns starting with `/_next/static/chunks/` do not match on Vercel. The e2e does the same with `**/_next/static/chunks/**/*.js` (`tests/auth-e2e/forms.spec.ts`).

The `/design` visual baselines are Linux-only. After a change to the living guide, regenerate them in Playwright's image (same version as `@playwright/test`); the script copies the repo without `node_modules` and `.env.local`, builds like CI and writes the new baselines into the snapshot folder:

```bash
docker run --rm --ipc=host -v "$PWD:/src:ro" -v "$PWD/tests/e2e/visual.spec.ts-snapshots:/out" mcr.microsoft.com/playwright:v1.65.1-noble bash /src/tools/e2e/visual-baseline.sh
```

## Daily commands

| Command                       | What it does                                                                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                    | Dev server on http://localhost:3000                                                                                                                       |
| `pnpm build`, `pnpm start`    | Production build and server                                                                                                                               |
| `pnpm lint`, `pnpm typecheck` | ESLint; TypeScript                                                                                                                                        |
| `pnpm format`                 | Prettier (CI runs `pnpm format:check`)                                                                                                                    |
| `pnpm test`                   | Unit tests (Vitest, `tests/unit`)                                                                                                                         |
| `pnpm db:test`                | Tenant isolation tests on a local Postgres 17 in Docker (`tests/db`); a container whose database does not answer is recreated                             |
| `pnpm test <file>`            | One unit test file, e.g. `pnpm test tests/unit/money.test.ts`                                                                                             |
| `pnpm db:test:file <file>`    | One database test file, on the database the last `pnpm db:test` set up (its container keeps running)                                                      |
| `pnpm e2e`                    | Playwright (`tests/e2e`); first run: `pnpm exec playwright install chromium webkit`                                                                       |
| `pnpm auth:e2e`               | Sign-in end to end on the local Supabase stack, a phone as another device that cannot reach localhost (builds into `.next-auth-e2e`, serves on 127.0.0.1) |
| `pnpm knip`                   | Unused files, exports and dependencies (must report nothing)                                                                                              |
| `pnpm env:check`              | Every variable the code reads is in `src/lib/env.mjs`, `.env.example` and `docs/environment.md`                                                           |
| `pnpm local:start`            | Local Supabase stack, migrated and seeded; writes `.env.local` if missing, or adds the stack's addresses it lacks                                         |
| `pnpm local:stop`             | Stops the local Supabase stack                                                                                                                            |
| `pnpm db:migrate`             | New migration against the local stack's `DIRECT_URL` (lockdown, `prisma migrate dev`, bootstrap, RLS check)                                               |
| `pnpm db:deploy`              | Applies migrations to the local stack's `DIRECT_URL` (lockdown, `prisma migrate deploy`, bootstrap, RLS check); refuses any other host                    |
| `pnpm db:deploy:hosted`       | The same against the hosted database, from `.env.hosted`, after you type the project ref (`docs/deploy.md` §5)                                            |
| `pnpm db:seed`                | Sample data into the local stack; refuses any other host                                                                                                  |
| `pnpm auth:sync`              | Diffs `supabase/auth/` against the hosted Auth settings, from `.env.hosted` after you type the project ref; `--apply` writes them                         |
| `pnpm brake:build`            | Rebuilds the 3D brake model in Blender (`BLENDER_BIN`); then `pnpm brake:optimize`                                                                        |

Run Vitest through these scripts, not `pnpm exec vitest`. On Windows, from a working directory with a lowercase drive letter (VS Code's terminal opens in `c:`), Vitest loads its runner under two file URLs (`c:` and `C:`) and every test fails with `Cannot read properties of undefined (reading 'config')`; pnpm starts scripts from `C:`.

## Docs

- [docs/environment.md](docs/environment.md): every environment variable, where it lives and how to get it.
- [docs/deploy.md](docs/deploy.md): a new environment from zero (Supabase, Resend, Google, Vercel).
- [docs/tenancy.md](docs/tenancy.md): how shop data stays isolated.
- [docs/design-system.md](docs/design-system.md): tokens and UI rules.

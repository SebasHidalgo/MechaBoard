@AGENTS.md

# Llave — project rules

- Package manager: pnpm only. Never use npm or yarn, never commit another lockfile.
- Structure: app code lives in `src/`. Routes in `src/app`, shared code in `src/lib`. Business logic will live in `src/server/modules`; components never touch the database.
- Language: UI text in Costa Rican Spanish (default "usted"). Code, comments and docs in English.
- Comments: short single lines, only when truly needed. No explanatory blocks.
- Tests: all tests live in `tests/` (`tests/unit` for Vitest, `tests/e2e` for Playwright).
- Brand: product name and tagline only via `src/lib/brand.ts`. Never hardcode them.
- Commits: prefix with the phase (e.g. `F0:`), max 3 lines, no AI attribution of any kind.
- Visual work: verify in a real browser at 1440 px and 390 px and look at the screenshots before calling it done.
- Checks before done: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e`.

## Design

- All UI follows `docs/design-system.md` and uses tokens only (`src/app/globals.css`); no raw colours or numeric z-index (`tests/unit/tokens.test.ts` enforces it).
- App screens use `.surface-app`, `text-app-*`, ≥ 44 px targets and `numeric` figures; money only through `src/lib/money.ts`.
- New screens pass an impeccable review and are checked at 1440 px and 390 px.

## Working speed

- While working, run only the tests related to the change; run the full local suite (`pnpm e2e`) once, at the end.
- No local Docker CI-mode runs unless GitHub CI fails.
- No design-review rounds unless the prompt asks for them: build with the design skills, then look at the screenshots yourself.
- After pushing, check CI once with `gh`; if it is still running, give the URL and finish. The next prompt starts by checking it.
- Reports stay short: what changed, what is left, defects. The Spanish verification is 10 lines at most.
- Local flags live in `.env.local` (documented in `.env.example`); never ask Guillermo to set variables in PowerShell. His commands are plain `pnpm build` and `pnpm start`.
- CI: pushes run the fast e2e set; WebKit (touch story), the overlap matrix and visual snapshots run on PRs to `main` and manual dispatch (`E2E_FULL=1`).
- Dead code is always deleted: when a change leaves code, files, exports or dependencies unused, delete them in the same commit. `pnpm knip` must report nothing (CI enforces it).

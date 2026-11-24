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

# Llave

Software for small and mid-size auto repair shops in Costa Rica.

## Development

Requires Node 24+ and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm lint
pnpm typecheck
pnpm test       # Vitest, tests/unit
pnpm e2e        # Playwright, tests/e2e (first run: pnpm exec playwright install chromium)
```

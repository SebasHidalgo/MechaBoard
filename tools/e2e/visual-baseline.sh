#!/bin/bash
# Inside mcr.microsoft.com/playwright (see README): copies the repo without node_modules or .env.local,
# builds with CI's placeholders and writes the /design baselines to /out.
set -e
mkdir -p /work && cd /src && tar --exclude=node_modules --exclude=.next --exclude=.next-auth-e2e --exclude=test-results --exclude=.git --exclude=docs.local --exclude=.env.local -cf - . | (cd /work && tar xf -)
cd /work
npm i -g pnpm@10.33.0 >/dev/null 2>&1
export CI=1 E2E_FULL=1 NEXT_PUBLIC_BRAKE_TEST=1 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:41321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ci-placeholder DATABASE_URL=postgresql://placeholder@127.0.0.1:1/placeholder
pnpm install --frozen-lockfile >/dev/null
pnpm build >/dev/null
pnpm exec playwright test tests/e2e/visual.spec.ts --project desktop-chromium --project mobile-chromium --update-snapshots=all --reporter=list
cp tests/e2e/visual.spec.ts-snapshots/*.png /out/

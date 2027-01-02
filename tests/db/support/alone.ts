/** The files that change what every database on the test server shares: each runs while no other suite does (support/server-turn.ts). */
export const ALONE = [
  "bootstrap.test.ts",
  "check-rls.test.ts",
  "deploy-job.test.ts",
  "migrate.test.ts",
  "runtime-password.test.ts",
  "startup-guard.test.ts",
];

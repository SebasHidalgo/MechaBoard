// This machine's .env files, for the configs and tools only: in the app, a read like this deploys the whole project.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv as parseDotenv } from "node:util";

const NEXT_ENV_FILES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
  ".env.production",
  ".env.production.local",
];

/** @param {string} name */
export function envFile(name) {
  const path = join(process.cwd(), name);
  return existsSync(path) ? parseDotenv(readFileSync(path, "utf8")) : {};
}

/** Not a VERCEL_ENV that vercel env pull wrote locally. @param {Record<string, string | undefined>} [env] @param {Record<string, string | undefined>[]} [files] */
export function onVercel(
  env = process.env,
  files = NEXT_ENV_FILES.map(envFile),
) {
  return (
    Boolean(env.VERCEL_ENV) &&
    !files.some((f) => "VERCEL_ENV" in f || "VERCEL" in f)
  );
}

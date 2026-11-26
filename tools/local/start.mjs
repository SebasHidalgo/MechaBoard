// Local development without hosted keys: starts the local Supabase stack and migrates it like a deploy
// (tools/auth/local-stack.mjs), loads the sample seed, and writes .env.local only if there is none.
// pnpm local:start
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { stackEnv } from "../auth/stack-env.mjs";

const node = (script, env = {}) =>
  execFileSync(process.execPath, [script], {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });

node("tools/auth/local-stack.mjs");
const stack = stackEnv();
node("tools/db/seed.mjs", { DIRECT_URL: stack.DIRECT_URL });

const local = {
  NEXT_PUBLIC_SUPABASE_URL: stack.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  DATABASE_URL: stack.DATABASE_URL,
  DIRECT_URL: stack.DIRECT_URL,
  ENABLE_DEV_ROUTES: "1",
};
if (existsSync(".env.local")) {
  console.log(
    ".env.local already exists and was not changed. To use the local stack, rename it and run pnpm local:start again.",
  );
} else {
  const text = readFileSync(".env.example", "utf8").replace(
    /^([A-Z][A-Z0-9_]+)=[^\r\n]*/gm,
    (line, k) => (k in local ? `${k}=${local[k]}` : line),
  );
  writeFileSync(".env.local", text);
  console.log("Wrote .env.local with the local stack's values.");
}
console.log(
  `Next: pnpm dev, then http://localhost:3000/entrar. Sign-in codes arrive in Mailpit: ${stack.MAILPIT_URL}`,
);

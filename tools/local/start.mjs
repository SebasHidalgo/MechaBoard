// pnpm local:start: the local stack, migrated and seeded, with its addresses in .env.local.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { stackEnv } from "../auth/stack-env.mjs";
import { fillLocal } from "./env-local.mjs";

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
  MAILPIT_URL: stack.MAILPIT_URL,
  ENABLE_DEV_ROUTES: "1",
};
if (existsSync(".env.local")) {
  const { text, added, moved, notRuntime, remote, hosted } = fillLocal(
    readFileSync(".env.local", "utf8"),
    local,
  );
  if (added.length || moved.length) writeFileSync(".env.local", text);
  if (added.length)
    console.log(`Added the local stack's ${added.join(", ")} to .env.local.`);
  if (moved.length)
    console.log(
      `.env.local now points ${moved.join(", ")} at the local stack's current ports, DATABASE_URL as the runtime role, mechaboard_runtime (docs/deploy.md §3).`,
    );
  if (notRuntime.length)
    console.log(
      "DATABASE_URL in .env.local logs the app in as another role than mechaboard_runtime: delete that line and run pnpm local:start again, which writes the runtime role's (docs/deploy.md §3).",
    );
  if (remote.length)
    console.log(
      `.env.local still sets ${remote.join(", ")} for another project: delete those lines and run pnpm local:start again. The hosted project's values belong in .env.hosted (docs/deploy.md §2.3).`,
    );
  if (hosted.length)
    console.log(
      `.env.local still holds ${hosted.join(", ")}, which only the hosted project uses: move ${hosted.length === 1 ? "it" : "them"} to .env.hosted, or delete ${hosted.length === 1 ? "it" : "them"} (docs/deploy.md §2.3).`,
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

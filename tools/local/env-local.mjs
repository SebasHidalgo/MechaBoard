// Adds the stack's addresses .env.local lacks; rewrites only the owner's DATABASE_URL and the stack's earlier ports.
import { parseEnv as parseDotenv } from "node:util";
import { isLocalUrl } from "../../src/lib/env.mjs";

const AUTH = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
];
const GROUPS = [AUTH, ["DATABASE_URL"], ["DIRECT_URL"]];
// Read only by pnpm db:deploy:hosted and pnpm auth:sync, from .env.hosted.
const HOSTED_ONLY = [
  "SUPABASE_ACCESS_TOKEN",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "RESEND_SMTP_KEY",
];

// A local address's user and port, or null.
const login = (/** @type {string | undefined} */ value) => {
  if (!isLocalUrl(value)) return null;
  const u = new URL(/** @type {string} */ (value));
  return { user: decodeURIComponent(u.username), port: u.port || "5432" };
};

// The stack's ports before F1-L (4132x, inside Linux's ephemeral range: docs/environment.md).
const EARLIER = /^4132\d$/;
const MOVABLE = ["NEXT_PUBLIC_SUPABASE_URL", "DATABASE_URL", "DIRECT_URL"];

/** @param {string} text the current .env.local @param {Record<string, string>} stack the local stack's addresses */
export function fillLocal(text, stack) {
  const moved = [];
  const before = parseDotenv(text);
  for (const k of MOVABLE) {
    const at = login(before[k]);
    if (!at || !EARLIER.test(at.port) || !stack[k]) continue;
    text = text.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${stack[k]}`);
    moved.push(k);
  }
  const owner = login(stack.DIRECT_URL);
  const runtime = login(stack.DATABASE_URL);
  const was = login(parseDotenv(text).DATABASE_URL);
  if (
    owner &&
    runtime &&
    runtime.user !== owner.user &&
    was?.user === owner.user &&
    was.port === owner.port
  ) {
    text = text.replace(
      /^DATABASE_URL=.*$/m,
      `DATABASE_URL=${stack.DATABASE_URL}`,
    );
    moved.push("DATABASE_URL");
  }
  const current = parseDotenv(text);
  const now = login(current.DATABASE_URL);
  const notRuntime =
    runtime && now && now.user !== runtime.user ? ["DATABASE_URL"] : [];
  const added = [];
  const remote = [];
  for (const group of GROUPS) {
    const present = group.filter((k) => current[k]);
    if (present.length === 0) added.push(...group);
    else if (present.length < group.length) remote.push(...present);
    else
      for (const k of present)
        if (
          k !== "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" &&
          !isLocalUrl(current[k])
        )
          remote.push(k);
  }
  const hosted = HOSTED_ONLY.filter((k) => current[k]);
  if (!added.length) return { text, added, moved, notRuntime, remote, hosted };
  const lines = added.map((k) => `${k}=${stack[k]}`).join("\n");
  const sep = text === "" || text.endsWith("\n") ? "" : "\n";
  return {
    text: `${text}${sep}# The local stack (pnpm local:start)\n${lines}\n`,
    added,
    moved,
    notRuntime,
    remote,
    hosted,
  };
}

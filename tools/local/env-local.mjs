// The local stack's addresses an existing .env.local lacks, added without changing a line someone wrote;
// Auth's URL and key go together. One line is moved: a DATABASE_URL that still logs the app in as the
// stack's owner, from before the runtime role, now logs it in as that role.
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

/**
 * @param {string} text the current .env.local
 * @param {Record<string, string>} stack the local stack's addresses
 */
export function fillLocal(text, stack) {
  const moved = [];
  if (
    stack.DATABASE_URL !== stack.DIRECT_URL &&
    parseDotenv(text).DATABASE_URL === stack.DIRECT_URL
  ) {
    text = text.replace(
      /^DATABASE_URL=.*$/m,
      `DATABASE_URL=${stack.DATABASE_URL}`,
    );
    moved.push("DATABASE_URL");
  }
  const current = parseDotenv(text);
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
  if (!added.length) return { text, added, moved, remote, hosted };
  const lines = added.map((k) => `${k}=${stack[k]}`).join("\n");
  const sep = text === "" || text.endsWith("\n") ? "" : "\n";
  return {
    text: `${text}${sep}# The local stack (pnpm local:start)\n${lines}\n`,
    added,
    moved,
    remote,
    hosted,
  };
}

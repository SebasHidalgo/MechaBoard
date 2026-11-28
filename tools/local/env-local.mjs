// The local stack's addresses an existing .env.local lacks, added without changing a line; Auth's URL and key go together.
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
  if (!added.length) return { text, added, remote, hosted };
  const lines = added.map((k) => `${k}=${stack[k]}`).join("\n");
  const sep = text === "" || text.endsWith("\n") ? "" : "\n";
  return {
    text: `${text}${sep}# The local stack (pnpm local:start)\n${lines}\n`,
    added,
    remote,
    hosted,
  };
}

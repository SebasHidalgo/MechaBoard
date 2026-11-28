// What pnpm local:start adds to an existing .env.local: the local stack's addresses it lacks. It never
// changes a line someone wrote; an address that points elsewhere is named for the person to delete.
// Auth's URL and its key go together: one without the other would pair two projects.
import { parseEnv as parseDotenv } from "node:util";
import { isLocalUrl } from "../../src/lib/env.mjs";

const AUTH = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
];
const GROUPS = [AUTH, ["DATABASE_URL"], ["DIRECT_URL"]];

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
  if (!added.length) return { text, added, remote };
  const lines = added.map((k) => `${k}=${stack[k]}`).join("\n");
  const sep = text === "" || text.endsWith("\n") ? "" : "\n";
  return {
    text: `${text}${sep}# The local stack (pnpm local:start)\n${lines}\n`,
    added,
    remote,
  };
}

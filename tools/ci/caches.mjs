// Keeps the Actions caches well under GitHub's 10 GB: deletes what no run restores any more (docs/deploy.md §5.10).
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const PULL = /^refs\/pull\/(\d+)\/merge$/;
// Each kind this repository saves, named without what makes one cache of it newer than another.
const KINDS = [
  // The browsers' (.github/actions/browsers): one per system, browsers, Playwright and runner image; the run comes last.
  /^(playwright-[a-z0-9]+-[a-z]+(?:\+[a-z]+)*-\d+\.\d+\.\d+-\d+\.\d+\.\d+)-\d+$/,
  // pnpm's store (actions/setup-node): one per lockfile.
  /^(node-cache-[\w-]+-pnpm)-[0-9a-f]{64}$/,
];
// Saved before, never restored now: Next's builds (every build starts cold), and the browsers' older names, the image before the browsers.
const RETIRED = [/^next-/, /^playwright-[a-z0-9]+-\d/];

// A cache's kind; null for one no run restores; undefined for one this repository did not save (CodeQL's).
function kindOf(key) {
  for (const kind of KINDS) {
    const m = kind.exec(key);
    if (m) return m[1];
  }
  return RETIRED.some((r) => r.test(key)) ? null : undefined;
}

/** The caches to delete: a closed pull request's (`open` holds those still open), the retired ones, and all but the newest of each kind on each branch. */
export function stale(caches, open) {
  const kept = new Set();
  return [...caches]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .filter((c) => {
      const pull = PULL.exec(c.ref);
      if (pull && !open.has(Number(pull[1]))) return true;
      const kind = kindOf(c.key);
      if (kind === undefined) return false;
      if (kind === null) return true;
      const at = `${c.ref} ${kind}`;
      if (kept.has(at)) return true;
      kept.add(at);
      return false;
    });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });
  const caches = JSON.parse(
    gh(
      "cache",
      "list",
      "--limit",
      "1000",
      "--json",
      "id,key,ref,createdAt,sizeInBytes",
    ),
  );
  const open = new Set(
    JSON.parse(
      gh(
        "pr",
        "list",
        "--state",
        "open",
        "--limit",
        "1000",
        "--json",
        "number",
      ),
    ).map((p) => p.number),
  );
  let freed = 0;
  for (const c of stale(caches, open)) {
    gh("cache", "delete", String(c.id));
    freed += c.sizeInBytes;
    console.log(`Deleted ${c.key} (${c.ref})`);
  }
  console.log(`Freed ${Math.round(freed / 1e6)} MB.`);
}

// Whether a change can affect what CI's heavy jobs test (the database, the app, sign-in): anything but
// docs, Markdown and Claude Code's own files. `checks` always runs; it reads the docs it tests.
// node tools/ci/changed.mjs <base-sha>   → prints code=true|false for $GITHUB_OUTPUT.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const DOCS_ONLY = [/\.md$/i, /^docs\//, /^\.claude\//];

/** @param {string[]} files */
export const touchesCode = (files) =>
  files.some((f) => !DOCS_ONLY.some((r) => r.test(f)));

// When the base is unknown or unreachable, everything runs.
function changedSince(base) {
  if (!/^[0-9a-f]{40}$/.test(base ?? "") || /^0+$/.test(base)) return null;
  try {
    const have = () =>
      execFileSync("git", ["cat-file", "-e", `${base}^{commit}`], {
        stdio: "ignore",
      });
    try {
      have();
    } catch {
      execFileSync("git", ["fetch", "--depth=1", "origin", base], {
        stdio: "ignore",
      });
    }
    // Without rename detection: a file moved from code into docs counts at its old path too.
    return execFileSync(
      "git",
      ["diff", "--name-only", "--no-renames", base, "HEAD"],
      {
        encoding: "utf8",
      },
    )
      .split("\n")
      .filter(Boolean);
  } catch {
    return null;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const files = changedSince(process.argv[2]);
  console.log(`code=${files === null || touchesCode(files)}`);
}

import { execFileSync } from "node:child_process";

/** Each text file of the repo as it is on disk, tracked or new, by its path (an empty one has no text); what .gitignore names stays out. One git reads them all: opening them one by one is the slow part on a busy computer. @param {string[]} paths @param {string} [cwd] @returns {Map<string, string>} */
export function repoTexts(paths = [], cwd = process.cwd()) {
  const out = execFileSync(
    "git",
    [
      "grep",
      "--untracked",
      "-I",
      "-z",
      "--full-name",
      // A person's own git settings would add to each line.
      "--no-line-number",
      "--no-column",
      "--no-color",
      "-e",
      "",
      "--",
      ...paths,
    ],
    { cwd, encoding: "utf8", maxBuffer: 1 << 28 },
  );
  /** @type {Map<string, string[]>} */
  const lines = new Map();
  for (let at = 0; at < out.length;) {
    const name = out.indexOf("\0", at);
    const end = out.indexOf("\n", name);
    const file = out.slice(at, name);
    const text = out.slice(name + 1, end + 1);
    const kept = lines.get(file);
    if (kept) kept.push(text);
    else lines.set(file, [text]);
    at = end + 1;
  }
  return new Map([...lines].map(([file, l]) => [file, l.join("")]));
}

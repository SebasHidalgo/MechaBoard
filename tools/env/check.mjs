// Every variable the code reads is in src/lib/env.mjs, .env.example and docs/environment.md, and every name
// there is read. Read = process.env.X, process.env["X"], env.X, quoted keys in parseEnv(…, [keys]) or in a
// `const keys = [...]` array, in src (minus src/generated and src/lib/env.mjs), tools, tests and root configs.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { appSchema, scriptSchema, testSchema } from "../../src/lib/env.mjs";

const PLATFORM = new Set([
  "CI",
  "NODE_ENV",
  "VERCEL_ENV",
  "VERCEL_BRANCH_URL",
  "MSYSTEM",
]);
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP = new Set(["src/generated", "src/lib/env.mjs"]);
const NAME = "[A-Z][A-Z0-9_]+";

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const path = `${dir}/${d.name}`;
    if (SKIP.has(path)) return [];
    if (d.isDirectory()) return walk(path);
    return CODE.test(d.name) ? [path] : [];
  });
const roots = readdirSync(".").filter((f) => /\.(ts|mts|mjs|cjs)$/.test(f));
const files = [...walk("src"), ...walk("tools"), ...walk("tests"), ...roots];

const quoted = (list) =>
  [...list.matchAll(new RegExp(`["'\`](${NAME})["'\`]`, "g"))].map((m) => m[1]);
const read = new Set();
for (const file of files) {
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(new RegExp(`\\benv\\.(${NAME})`, "g")))
    read.add(m[1]);
  for (const m of src.matchAll(
    new RegExp(`\\bprocess\\.env\\[["'\`](${NAME})["'\`]\\]`, "g"),
  ))
    read.add(m[1]);
  for (const m of src.matchAll(
    /\bparseEnv\([^)]*?\[([^\]]*)\]|\bconst keys = \[([^\]]*)\]/g,
  ))
    for (const k of quoted(m[1] ?? m[2])) read.add(k);
}

const schemas = new Set(
  [appSchema, scriptSchema, testSchema].flatMap((s) => Object.keys(s.shape)),
);
const example = new Set(
  [
    ...readFileSync(".env.example", "utf8").matchAll(
      new RegExp(`^#?\\s*(${NAME})=`, "gm"),
    ),
  ].map((m) => m[1]),
);
const docs = new Set(
  readFileSync(join("docs", "environment.md"), "utf8")
    .split("\n")
    .filter((l) => l.startsWith("|"))
    .flatMap((l) => [...l.split("|")[1].matchAll(/`([A-Z][A-Z0-9_]+)`/g)])
    .map((m) => m[1]),
);

const problems = [];
const report = (names, what) => {
  for (const n of [...names].sort()) problems.push(`  ${n}: ${what}`);
};
const missing = (from) => [...read].filter((n) => !from.has(n));
const unread = (from) => [...from].filter((n) => !read.has(n));
report(missing(schemas), "read by code, missing from src/lib/env.mjs");
report(
  missing(example).filter((n) => !PLATFORM.has(n)),
  "read by code, missing from .env.example",
);
report(missing(docs), "read by code, missing from docs/environment.md");
report(unread(schemas), "in src/lib/env.mjs, read by nothing");
report(unread(example), "in .env.example, read by nothing");
report(unread(docs), "in docs/environment.md, read by nothing");

if (problems.length) {
  console.error(
    `env:check: ${problems.length} problem(s):\n${problems.join("\n")}\nSee docs/environment.md.`,
  );
  process.exit(1);
}
console.log(`env:check: ${read.size} variables, all documented.`);

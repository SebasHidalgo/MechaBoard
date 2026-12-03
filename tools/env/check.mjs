// The code's variables match src/lib/env.mjs, .env.example and docs/environment.md, both ways.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  PRODUCTION_ONLY,
  appSchema,
  scriptSchema,
  testSchema,
} from "../../src/lib/env.mjs";

const PLATFORM = new Set([
  "CI",
  "NODE_ENV",
  "VERCEL_ENV",
  "NEXT_PUBLIC_VERCEL_ENV",
  "VERCEL_BRANCH_URL",
  "VERCEL_REGION",
  "NEXT_RUNTIME",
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

// docs/environment.md's "On Vercel" table: every app variable but this machine's and the tests', production's marked required.
const LOCAL_ONLY = new Set([
  "ENABLE_DEV_ROUTES",
  "NEXT_PUBLIC_BRAKE_TEST",
  "NEXT_PUBLIC_ANALYTICS_TEST",
  "PILOT_FAKE",
  "PILOT_FAKE_LOG",
  "NEXT_DIST_DIR",
]);
const onVercel = new Map(
  (
    readFileSync(join("docs", "environment.md"), "utf8").split(
      /^## On Vercel$/m,
    )[1] ?? ""
  )
    .split(/^## /m)[0]
    .split("\n")
    .filter((l) => l.startsWith("| `"))
    .map((l) => l.split("|").map((c) => c.trim()))
    .map((cells) => [cells[1].replaceAll("`", ""), cells[2]]),
);

const problems = [];
const report = (names, what) => {
  for (const n of [...names].sort()) problems.push(`  ${n}: ${what}`);
};
report(
  Object.keys(appSchema.shape).filter(
    (n) => !PLATFORM.has(n) && !LOCAL_ONLY.has(n) && !onVercel.has(n),
  ),
  'read by the app, missing from docs/environment.md\'s "On Vercel"',
);
report(
  [...onVercel.keys()].filter((n) => !(n in appSchema.shape)),
  'in "On Vercel", not an app variable',
);
report(
  PRODUCTION_ONLY.filter((n) => !onVercel.get(n)?.startsWith("Required")),
  'production\'s build needs it: "Required" in "On Vercel"\'s Production column',
);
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

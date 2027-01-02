// The code and the repo's setup files match docs/deploy.md, both ways; tools/env/guide.mjs holds each check.
import { existsSync } from "node:fs";
import {
  PRODUCTION_ONLY,
  VERCEL_ONLY,
  appSchema,
  scriptSchema,
  testSchema,
} from "../../src/lib/env.mjs";
import { AUTH_SETTINGS } from "../auth/settings.mjs";
import {
  authProblems,
  bootstrapRoles,
  ciProblems,
  commandProblems,
  docRefs,
  leaves,
  parseJsonc,
  pathProblems,
  pointerProblems,
  pointersIn,
  roleProblems,
  sectionProblems,
  selfPointerProblems,
  syncedFields,
  unreadConfig,
  variableProblems,
  vercelProblems,
  versionProblems,
} from "./guide.mjs";
import { repoTexts } from "./repo-texts.mjs";

const PLATFORM = [
  "CI",
  "NODE_ENV",
  "VERCEL_ENV",
  "NEXT_PUBLIC_VERCEL_ENV",
  "VERCEL_BRANCH_URL",
  "VERCEL_REGION",
  "NEXT_RUNTIME",
  "GITHUB_REF",
  "MSYSTEM",
];
// Every app variable but these is set on Vercel (docs/deploy.md §3, "Nunca" on Production).
const LOCAL_ONLY = [
  "ENABLE_DEV_ROUTES",
  "NEXT_PUBLIC_ANALYTICS_TEST",
  "PILOT_FAKE",
  "PILOT_FAKE_LOG",
  "NEXT_DIST_DIR",
  "MAILPIT_URL",
];
// Code that reads variables: the app, the tools, the tests and the configs at the root.
const CODE =
  /^(?:(?:src|tools|tests)\/.+\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)|[^/]+\.(?:ts|mts|mjs|cjs))$/;
const NOT_READ = /^src\/(?:generated\/|lib\/env\.mjs$)/;
const NAME = "[A-Z][A-Z0-9_]+";
// A pointer from the repo to the guide, or to a guide that is gone; applied migrations and the applied bootstrap stay as they ran.
const FROZEN =
  /^(prisma\/migrations\/|prisma\/sql\/bootstrap\.sql$|src\/generated\/)/;
const READABLE =
  /\.(ts|tsx|mjs|mts|js|json|jsonc|md|yml|yaml|sql|prisma|txt|html|css)$|^\.env\.example$/;
// Its fixtures point at nothing on purpose.
const SELF_TEST = "tests/unit/deploy-guide.test.ts";

const quoted = (list) =>
  [...list.matchAll(new RegExp(`["'\`](${NAME})["'\`]`, "g"))].map((m) => m[1]);

/** Everything docs/deploy.md and the repo say differently, and how many variables the code reads. */
export function repoProblems() {
  const texts = repoTexts();
  const read = new Set();
  for (const [file, src] of texts) {
    if (!CODE.test(file) || NOT_READ.test(file)) continue;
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

  const text = (path) => {
    const found = texts.get(path);
    if (found === undefined) throw new Error(`${path} is not in the repo`);
    return found;
  };
  const guide = text("docs/deploy.md");
  const sync = text("tools/auth/sync.mjs");
  const example = [
    ...text(".env.example").matchAll(new RegExp(`^#?\\s*(${NAME})=`, "gm")),
  ].map((m) => m[1]);
  const pkg = JSON.parse(text("package.json"));
  const local = parseJsonc(text("supabase/config.jsonc"));

  const references = [];
  const gone = [];
  for (const [file, body] of texts) {
    if (FROZEN.test(file) || !READABLE.test(file) || file === SELF_TEST)
      continue;
    if (file !== "docs/deploy.md")
      for (const ref of pointersIn(body)) references.push({ file, ref });
    for (const name of docRefs(body))
      if (!existsSync(`docs/${name}.md`))
        gone.push(`  ${file}: names docs/${name}.md, which does not exist`);
  }

  const problems = [
    ...sectionProblems(guide),
    ...variableProblems({
      guide,
      app: Object.keys(appSchema.shape),
      scripts: Object.keys(scriptSchema.shape),
      tests: Object.keys(testSchema.shape),
      platform: PLATFORM,
      localOnly: LOCAL_ONLY,
      productionOnly: PRODUCTION_ONLY,
      vercelOnly: VERCEL_ONLY,
      required: Object.entries(appSchema.shape)
        .filter(
          ([k, v]) => !PLATFORM.includes(k) && !v.safeParse(undefined).success,
        )
        .map(([k]) => k),
      read: [...read],
      example,
    }),
    ...vercelProblems({ guide, vercel: JSON.parse(text("vercel.json")) }),
    ...ciProblems({ guide, ci: text(".github/workflows/ci.yml") }),
    ...authProblems({
      guide,
      local: leaves(local.auth, "auth"),
      settings: AUTH_SETTINGS,
      synced: syncedFields(sync),
      configUnread: unreadConfig(
        leaves(JSON.parse(text("supabase/auth/config.json"))),
        sync,
      ),
    }),
    ...roleProblems({
      guide,
      roles: bootstrapRoles(text("prisma/sql/bootstrap.sql")),
    }),
    ...commandProblems({ guide, scripts: Object.keys(pkg.scripts) }),
    ...pathProblems({ guide }),
    ...selfPointerProblems(guide),
    ...pointerProblems({ guide, references }),
    ...(references.length
      ? []
      : [
          "  no pointer to docs/deploy.md found in the repo: the scan of tracked files is broken",
        ]),
    ...gone,
    ...versionProblems({
      guide,
      versions: {
        node: `Node ${pkg.engines.node.replace(/\D/g, "")}`,
        pnpm: pkg.packageManager.replace("@", " "),
        supabase: /supabase@([\d.]+)/.exec(text("tools/auth/stack-env.mjs"))[1],
        postgres: `Postgres ${local.db.major_version}`,
      },
    }),
  ];

  return { problems, variables: read.size };
}

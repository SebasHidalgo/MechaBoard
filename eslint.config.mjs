import path from "node:path";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// The code's boundaries (docs/tenancy.md, "Code boundaries"); tests/unit/boundaries.test.ts proves
// each one catches its violation. Rule options do not merge across blocks, so each block below
// lists every restriction its files get.
const MESSAGE = {
  ownerClient:
    "Only src/server/db/tenant.ts, identity.ts, pilot.ts, forms.ts, job.ts, operator.ts, guest.ts and catalog.ts use the database client.",
  dataEntry: "Shop data is reached only from src/server/modules.",
  modules: "Pages, actions and routes read data through src/server/modules.",
  noServer: "Code both sides use never imports from @/server.",
  client: 'A "use client" file never imports from src/server, not even a type.',
};
const ENTRY_NAMES = ["withShop", "savePilotRequest", "withJob", "withCatalog"];
const OWNER_CLIENT = {
  regex: "^@/server/db/client$",
  message: MESSAGE.ownerClient,
};
const DATA_LAYER = [
  {
    importNames: ENTRY_NAMES,
    regex: "^@/server/db(/index|/tenant)?$",
    message: MESSAGE.dataEntry,
  },
  { regex: "^@/server/db/identity$", message: MESSAGE.modules },
];
const NO_DB = { regex: "^@/server/db(/.*)?$", message: MESSAGE.modules };
const NO_SERVER = { regex: "^@/server(/.*)?$", message: MESSAGE.noServer };
const restrict = (...patterns) => ({
  "@typescript-eslint/no-restricted-imports": ["error", { patterns }],
});

// The same boundaries on resolved paths, for what a pattern on the import string cannot see:
// relative and dynamic imports. And a "use client" file, bundled for the browser, imports nothing
// from src/server, not even a type.
const boundaries = {
  meta: { type: "problem", messages: MESSAGE },
  create(context) {
    const root = context.cwd;
    const rel = (abs) =>
      path
        .relative(root, abs)
        .split(path.sep)
        .join("/")
        .replace(/\.(ts|tsx|mts|mjs|js)$/, "")
        .replace(/\/index$/, "");
    const file = rel(context.filename);
    const client = context.sourceCode.ast.body[0]?.directive === "use client";
    const under = (p, ...dirs) =>
      dirs.some((d) => p === d || p.startsWith(`${d}/`));
    const check = (node, names, viaPattern) => {
      const source = node.source?.value;
      if (typeof source !== "string") return;
      const target = source.startsWith("@/")
        ? rel(path.resolve(root, "src", source.slice(2)))
        : source.startsWith(".")
          ? rel(path.resolve(path.dirname(context.filename), source))
          : null;
      if (!target) return;
      const report = (messageId) => context.report({ node, messageId });
      if (client && under(target, "src/server")) return report("client");
      // The import patterns cover an alias spelled the canonical way; any other spelling is resolved.
      if (viaPattern && source === `@/${target.slice("src/".length)}`) return;
      if (
        target === "src/server/db/client" &&
        ![
          "src/server/db/tenant",
          "src/server/db/identity",
          "src/server/db/pilot",
          "src/server/db/forms",
          "src/server/db/job",
          "src/server/db/operator",
          "src/server/db/guest",
          "src/server/db/catalog",
        ].includes(file)
      )
        return report("ownerClient");
      if (
        under(
          file,
          "src/shared",
          "src/lib",
          "src/components",
          "src/features",
        ) &&
        under(target, "src/server")
      )
        return report("noServer");
      if (under(file, "src/app") && under(target, "src/server/db"))
        return report("modules");
      if (
        target === "src/server/db/identity" &&
        !under(file, "src/server/modules", "src/server/auth", "src/server/db")
      )
        return report("modules");
      if (
        (target === "src/server/db" || target === "src/server/db/tenant") &&
        !under(file, "src/server/modules", "src/server/db") &&
        (!names || names.some((n) => ENTRY_NAMES.includes(n)))
      )
        return report("dataEntry");
    };
    // Named imports and re-exports say what they take; anything else counts as everything.
    const named = (specifiers) =>
      specifiers.every(
        (s) => s.type === "ImportSpecifier" || s.type === "ExportSpecifier",
      )
        ? specifiers.map((s) => s.imported?.name ?? s.local.name)
        : null;
    const alias = (node) => String(node.source?.value).startsWith("@/");
    return {
      ImportDeclaration: (n) => check(n, named(n.specifiers), alias(n)),
      ExportNamedDeclaration: (n) => check(n, named(n.specifiers), alias(n)),
      ExportAllDeclaration: (n) => check(n, null, alias(n)),
      ImportExpression: (n) => check(n, null, false),
    };
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { mechaboard: { rules: { boundaries } } },
    rules: { "mechaboard/boundaries": "error" },
  },
  // Everything in src not covered below: the database client and the data layer are off limits.
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: restrict(OWNER_CLIENT, ...DATA_LAYER),
  },
  {
    files: ["src/app/**/*.{ts,tsx}"],
    rules: restrict(NO_DB),
  },
  {
    files: [
      "src/shared/**/*.{ts,tsx}",
      "src/lib/**/*.{ts,tsx}",
      "src/components/**/*.{ts,tsx}",
      "src/features/**/*.{ts,tsx}",
    ],
    rules: restrict(NO_SERVER),
  },
  {
    files: ["src/server/auth/**/*.ts"],
    rules: restrict(OWNER_CLIENT, DATA_LAYER[0]),
  },
  {
    files: ["src/server/modules/**/*.ts", "src/server/db/**/*.ts"],
    rules: restrict(OWNER_CLIENT),
  },
  {
    files: [
      "src/server/db/tenant.ts",
      "src/server/db/identity.ts",
      "src/server/db/pilot.ts",
      "src/server/db/forms.ts",
      "src/server/db/job.ts",
      "src/server/db/operator.ts",
      "src/server/db/guest.ts",
      "src/server/db/catalog.ts",
    ],
    rules: { "@typescript-eslint/no-restricted-imports": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // pnpm auth:e2e builds here.
    ".next-auth-e2e/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Prisma client, generated on install.
    "src/generated/**",
    // Each person's own files, out of git.
    "docs.local/**",
  ]),
]);

export default eslintConfig;

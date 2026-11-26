import path from "node:path";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// The code's boundaries (docs/tenancy.md, "Code boundaries"); tests/unit/boundaries.test.ts proves
// each one catches its violation. Rule options do not merge across blocks, so each block below
// lists every restriction its files get.
const OWNER_CLIENT = {
  regex: "^(@/server/db|\\.\\.?(/.*)?)/client$",
  message: "Only src/server/db/tenant.ts and identity.ts use the owner client.",
};
const DB_ENTRY = {
  importNames: ["withShop", "systemDb", "withAdvisoryLock"],
  message: "Shop and system data are reached only from src/server/modules.",
};
const DATA_LAYER = [
  { ...DB_ENTRY, regex: "^@/server/db(/index|/tenant)?$" },
  {
    regex: "^@/server/db/identity$",
    message: "Pages, actions and routes read data through src/server/modules.",
  },
];
const NO_DB = {
  regex: "^@/server/db(/.*)?$",
  message: "Pages, actions and routes read data through src/server/modules.",
};
const NO_SERVER = {
  regex: "^@/server(/.*)?$",
  message: "Code both sides use never imports from @/server.",
};
const restrict = (...patterns) => ({
  "@typescript-eslint/no-restricted-imports": ["error", { patterns }],
});

// A "use client" file is bundled for the browser: nothing from src/server, not even a type.
const clientBoundary = {
  meta: {
    type: "problem",
    messages: {
      server:
        'A "use client" file never imports from src/server, not even a type.',
    },
  },
  create(context) {
    const first = context.sourceCode.ast.body[0];
    if (first?.directive !== "use client") return {};
    const server = path.resolve(context.cwd, "src/server");
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source !== "string") return;
      const target = source.startsWith("@/")
        ? path.resolve(context.cwd, "src", source.slice(2))
        : source.startsWith(".")
          ? path.resolve(path.dirname(context.filename), source)
          : null;
      if (target && (target === server || target.startsWith(server + path.sep)))
        context.report({ node, messageId: "server" });
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { llave: { rules: { "client-boundary": clientBoundary } } },
    rules: { "llave/client-boundary": "error" },
  },
  // Everything in src not covered below: the owner client and the data layer are off limits.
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
    files: ["src/server/db/tenant.ts", "src/server/db/identity.ts"],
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
  ]),
]);

export default eslintConfig;

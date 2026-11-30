import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The running app logs in only as mechaboard_runtime (DATABASE_URL); the owner's connection
// (DIRECT_URL) belongs to the deploy tools and the tests' setup. Nothing under src/ builds another
// connection: one client, src/server/db/client.ts, on DATABASE_URL alone.
const CLIENT = "src/server/db/client.ts";
// env.mjs validates the scripts' variables, DIRECT_URL among them, for tools/ and prisma.config.ts;
// it connects to nothing.
const ENV = "src/lib/env.mjs";

const RULES: [RegExp, string][] = [
  [/from\s+["']pg["']|require\(\s*["']pg["']\s*\)/, "imports pg"],
  [/@prisma\/adapter-pg|\bPrismaPg\b/, "builds a Prisma adapter"],
  [/new\s+PrismaClient\b/, "builds a Prisma client"],
  [/\bDIRECT_URL\b/, "reads the owner's DIRECT_URL"],
  [/postgres(ql)?:\/\/postgres[.:@]/, "names the owner in a database URL"],
];

/** What a file under src/ does that only the database client may, or nothing may. */
function violations(path: string, text: string) {
  const found = RULES.filter(([re]) => re.test(text)).map(([, what]) => what);
  if (path === CLIENT)
    return found.filter(
      (w) => w !== "builds a Prisma adapter" && w !== "builds a Prisma client",
    );
  if (path === ENV)
    return found.filter((w) => w !== "reads the owner's DIRECT_URL");
  return found;
}

const tracked = execFileSync("git", ["ls-files", "-z", "src"], {
  encoding: "utf8",
})
  .split("\0")
  .filter((f) => /\.(m?[jt]sx?)$/.test(f) && !f.startsWith("src/generated/"));

describe("the app's connections", () => {
  it("nothing under src/ imports or builds a connection but the database client", () => {
    const bad = tracked.flatMap((f) =>
      violations(f, readFileSync(f, "utf8")).map((w) => `${f} ${w}`),
    );
    expect(bad).toEqual([]);
  });

  it("the database client connects with DATABASE_URL, and nothing else, over verified TLS", () => {
    const text = readFileSync(CLIENT, "utf8");
    // pgSettings (src/lib/db-tls.mjs) adds TLS for any host but this machine's.
    expect(text.match(/pgSettings\([^,)]*/g)).toEqual([
      'pgSettings(process.env.DATABASE_URL ?? ""',
    ]);
    expect(text).not.toMatch(/connectionString|\bssl:/);
  });

  it.each([
    ["a pg pool", 'import pg from "pg";\nnew pg.Pool({});', "imports pg"],
    [
      "a second Prisma client",
      'import { PrismaClient } from "@/generated/prisma/client";\nnew PrismaClient();',
      "builds a Prisma client",
    ],
    [
      "an adapter on the owner's URL",
      "new PrismaPg({ connectionString: process.env.DIRECT_URL });",
      "reads the owner's DIRECT_URL",
    ],
    [
      "a URL naming the owner",
      'const url = "postgresql://postgres.abcdefghijklmnopqrst:x@h:6543/postgres";',
      "names the owner in a database URL",
    ],
  ])("catches %s outside the client", (_, code, what) => {
    expect(violations("src/server/modules/x.ts", code)).toContain(what);
  });
});

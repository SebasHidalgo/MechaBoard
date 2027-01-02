// CI's check of the names a change gives its migrations and bootstrap, against its base (CLAUDE.md, "Migrations"). node tools/ci/migration-names.mjs <base commit>
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  migrationsIn,
  nameProblems,
  oddMigrationsIn,
} from "../db/migration-rules.mjs";

const LIST = "prisma/sql/bootstrap-versions.txt";
const versions = (/** @type {string} */ text) => text.match(/^\d{14}/gm) ?? [];
const git = (/** @type {string[]} */ ...args) =>
  execFileSync("git", args, { encoding: "utf8" });

const base = process.argv[2] ?? "";
// A manual run has no base; its pull request's own run checked it.
if (!/^[0-9a-f]{40}$/.test(base) || /^0+$/.test(base)) {
  console.log("migration-names: no base commit to compare with.");
  process.exit(0);
}
const problems = nameProblems({
  was: {
    migrations: git("ls-tree", "--name-only", `${base}:prisma/migrations`)
      .split("\n")
      .filter((m) => /^\d{14}_/.test(m)),
    versions: versions(git("show", `${base}:${LIST}`)),
  },
  now: {
    migrations: migrationsIn(),
    versions: versions(readFileSync(LIST, "utf8")),
  },
  today: new Date().toISOString().slice(0, 10).replaceAll("-", ""),
});
problems.push(
  ...oddMigrationsIn().map(
    (m) =>
      `${m}: a migration's name starts with its 14 digits, as in 20270115093000_limits.`,
  ),
);
for (const p of problems) console.error(p);
if (problems.length) process.exit(1);
console.log("migration-names: every new name sorts after main's.");

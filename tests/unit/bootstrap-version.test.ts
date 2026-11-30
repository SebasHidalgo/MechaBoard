import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Every change to bootstrap.sql gives it a newer version, which the database records and an older
// bootstrap is refused by (deploy forward only, docs/deploy.md §5). bootstrap-versions.txt lists each
// version with its file's SHA-256, oldest first.
it("bootstrap.sql's version is the newest listed, with this very file's hash", () => {
  const file = readFileSync("prisma/sql/bootstrap.sql");
  const version = file
    .toString("utf8")
    .match(/set_config\('app\.bootstrap_version', '(\d{14})', true\)/)?.[1];
  const sha = createHash("sha256").update(file).digest("hex");
  const listed = readFileSync("prisma/sql/bootstrap-versions.txt", "utf8")
    .split("\n")
    .filter((l) => l.trim() && !l.startsWith("#"))
    .map((l) => l.trim().split(/\s+/));
  for (let i = 1; i < listed.length; i++)
    expect(listed[i][0] > listed[i - 1][0], listed[i].join(" ")).toBe(true);
  expect(
    listed.at(-1),
    "bootstrap.sql changed: give it a newer version (its set_config('app.bootstrap_version') line) and add `<version> <sha256>` as the last line of prisma/sql/bootstrap-versions.txt",
  ).toEqual([version, sha]);
});

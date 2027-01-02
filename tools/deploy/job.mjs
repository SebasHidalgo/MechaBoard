// The steps of .github/workflows/deploy-db.yml, each a command. node tools/deploy/job.mjs <step> [arguments]
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import * as github from "./github.mjs";
import { lastWords, steps } from "./steps.mjs";
import { Stop } from "./stop.mjs";

const all = steps({
  github,
  // Loaded only by the steps with the key: the others run with nothing installed.
  hosted: async (since) => {
    const { hostedTarget, pendingOn, runSteps } = await import("./apply.mjs");
    const to = hostedTarget({
      url: process.env.DIRECT_URL,
      expected: process.env.HOSTED_PROJECT_REF,
      branch: process.env.GITHUB_REF,
    });
    return {
      pending: () => pendingOn(to.url, since),
      run: () => runSteps(to),
    };
  },
  commit: () =>
    execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  write: appendFileSync,
  say: console.log,
});

const [step = "", ...args] = process.argv.slice(2);
const fail = (/** @type {unknown} */ e) => {
  console.error(lastWords(step, e));
  process.exit(1);
};
process.on("uncaughtException", fail);
if (!Object.hasOwn(all, step))
  fail(
    new Stop(
      `Usage: node tools/deploy/job.mjs ${Object.keys(all).join(" | ")}`,
    ),
  );
try {
  await /** @type {Record<string, (...args: string[]) => unknown>} */ (all)[
    step
  ](...args);
} catch (e) {
  fail(e);
}

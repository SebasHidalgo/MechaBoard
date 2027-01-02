// What GitHub says of this commit, before and while its deploy waits (docs/deploy.md §5.15). Needs GH_TOKEN and GH_REPO.
import { execFileSync } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { Stop } from "./stop.mjs";

export const APPROVAL = "hosted-db-approval";

const ghApi = (/** @type {string} */ path) =>
  JSON.parse(
    execFileSync("gh", ["api", `repos/{owner}/{repo}/${path}`], {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );

/** @typedef {{ id: number, status: string, conclusion: string | null, head_sha: string }} Run */

/** CI's answer on a commit of main: still coming, passed, or why not. @param {Run[]} runs its push runs @returns {"wait" | "passed" | { stop: string }} */
export function ciAnswer(runs) {
  const run = runs.toSorted((a, b) => b.id - a.id)[0];
  if (!run || run.status !== "completed") return "wait";
  if (run.conclusion === "success") return "passed";
  return {
    stop:
      run.conclusion === "cancelled"
        ? "CI was cancelled on this commit, as GitHub does with a run that waits when a newer merge comes: the newer commit deploys both. If there is none, run CI again, then this."
        : `CI ended in «${run.conclusion}» on this commit. Nothing was deployed: get CI green there (Re-run failed jobs, or a fix in a new pull request), then Re-run all jobs here.`,
  };
}

/** Waits for CI on main to pass on this commit. @param {string} sha @param {{ api?: (path: string) => any, pause?: () => Promise<unknown>, tries?: number }} [options] */
export async function ciPassed(
  sha,
  { api = ghApi, pause = () => setTimeout(20_000), tries = 270 } = {},
) {
  let silent = 0;
  for (let n = 0; n < tries; n++) {
    let answer = /** @type {ReturnType<typeof ciAnswer>} */ ("wait");
    try {
      answer = ciAnswer(
        api(
          `actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&branch=main`,
        ).workflow_runs,
      );
      silent = 0;
    } catch {
      if (++silent === 10)
        throw new Stop(
          "GitHub does not answer about CI. Nothing was deployed.",
        );
    }
    if (answer === "passed") return;
    if (answer !== "wait") throw new Stop(answer.stop);
    await pause();
  }
  throw new Stop(
    "CI did not finish on this commit in time. Nothing was deployed.",
  );
}

/** The commit this workflow deployed last, or null; stops when it is newer than this one, so an older commit never runs after it. @param {string} sha @param {{ api?: (path: string) => any }} [options] */
export function lastDeployed(sha, { api = ghApi } = {}) {
  let last = null;
  try {
    /** @type {Run[]} */
    const runs = api(
      "actions/workflows/deploy-db.yml/runs?branch=main&event=push&status=success&per_page=5",
    ).workflow_runs;
    for (const { head_sha } of runs) {
      if (head_sha === sha) {
        last ??= sha;
        continue;
      }
      // «ahead»: that one holds this commit and more.
      const { status } = api(`compare/${sha}...${head_sha}?per_page=1`);
      if (status !== "behind")
        throw new Stop(
          `${head_sha.slice(0, 8)}, newer than this commit, is deployed already: it holds this one's changes. Nothing was run.`,
        );
      last ??= head_sha;
    }
  } catch (e) {
    if (e instanceof Stop) throw e;
    throw new Stop(
      "GitHub does not say which commit was deployed last. Nothing was run.",
    );
  }
  return last;
}

/** Whether the repository's owner approved this very run; an environment nobody set up asks no one. @param {string} run @param {string} owner @param {{ api?: (path: string) => any }} [options] */
export function approvedBy(run, owner, { api = ghApi } = {}) {
  let list = [];
  try {
    list = api(`actions/runs/${run}/approvals`);
  } catch {
    // Said below: no answer is no approval.
  }
  const yes = list.some(
    (/** @type {any} */ a) =>
      a.state === "approved" &&
      a.user?.login === owner &&
      a.environments?.some((/** @type {any} */ e) => e.name === APPROVAL),
  );
  if (!yes)
    throw new Stop(
      `Nobody's approval of this run is on record. Check that the environment ${APPROVAL} has ${owner} as its required reviewer (docs/deploy.md §2.19). Nothing was run.`,
    );
}

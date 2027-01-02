// The steps of .github/workflows/deploy-db.yml (docs/deploy.md §5.15). node tools/deploy/job.mjs <step> [arguments]
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { approvedBy, ciPassed, lastDeployed } from "./github.mjs";
import { Stop } from "./stop.mjs";

const commit = () =>
  execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
// Loaded only by the steps with the key: the others run with nothing installed.
const load = async () => {
  const { hostedTarget, pendingOn, runSteps } = await import("./apply.mjs");
  const to = hostedTarget({
    url: process.env.DIRECT_URL,
    expected: process.env.HOSTED_PROJECT_REF,
    branch: process.env.GITHUB_REF,
  });
  return { to, pendingOn, runSteps };
};
const shaOrNull = (/** @type {string | undefined} */ s) =>
  /^[0-9a-f]{40}$/.test(s ?? "") ? /** @type {string} */ (s) : null;

/** @type {Record<string, (...args: string[]) => Promise<void> | void>} */
const STEPS = {
  // Without the key: CI passed here, and nothing newer is deployed.
  ready: async (output) => {
    const sha = commit();
    await ciPassed(sha);
    const last = lastDeployed(sha);
    appendFileSync(output, `last=${last ?? ""}\n`);
    console.log(
      `CI passed on ${sha.slice(0, 8)}. Deployed last: ${last?.slice(0, 8) ?? "none by this workflow"}.`,
    );
  },
  // With the key, read only.
  plan: async (since, output, summary) => {
    const { to, pendingOn } = await load();
    const { pending, reasons } = await pendingOn(to.url, shaOrNull(since));
    appendFileSync(
      output,
      `brake=${reasons.length ? "stop" : "clear"}\nreasons=${JSON.stringify(reasons)}\n`,
    );
    console.log(`Pending migrations: ${pending.join(", ") || "none"}.`);
    console.log(
      reasons.length
        ? `The brake stops this deploy:\n${reasons.join("\n")}`
        : "The brake lets it through.",
    );
    appendFileSync(
      summary,
      reasons.length
        ? [
            "## El deploy de la base espera su aprobación",
            "",
            "Producción sigue en la versión anterior y la base no cambió. Este commit puede borrar o reescribir datos que ya existen, o hace algo que el freno no conoce:",
            "",
            ...reasons.map((r) => `- ${r.replaceAll("`", "'")}`),
            "",
            "Para seguir: **Review deployments → hosted-db-approval → Approve and deploy**. Para no seguir: **Reject**. Qué revisar antes: `docs/deploy.md`, 5.15.",
            "",
          ].join("\n")
        : `Migraciones pendientes: ${pending.join(", ") || "ninguna"}. El freno no encontró nada que borre ni reescriba datos.\n`,
    );
  },
  approved: (run, owner) => {
    approvedBy(run, owner);
    console.log(`${owner} approved this run.`);
  },
  // Right before the key is used: a newer commit may have gone first meanwhile.
  current: () => {
    lastDeployed(commit());
    console.log("Nothing newer is deployed.");
  },
  // With the key: only what the plan said, or what was approved.
  apply: async (since, allowed) => {
    const { to, pendingOn, runSteps } = await load();
    const { pending, reasons } = await pendingOn(to.url, shaOrNull(since));
    const known = JSON.parse(allowed);
    const extra = reasons.filter((r) => !known.includes(r));
    if (extra.length)
      throw new Stop(
        `The database is not as it was when this run looked. Nothing was run: Re-run all jobs looks again.\n${extra.join("\n")}`,
      );
    runSteps(to);
    console.log(
      `Deployed. Migrations applied: ${pending.join(", ") || "none"}.`,
    );
  },
};

const [step, ...args] = process.argv.slice(2);
// Any error but a Stop could quote an address or a row: its kind is all that is said.
const fail = (/** @type {unknown} */ e) => {
  console.error(
    e instanceof Stop
      ? e.message
      : `${step}: an unexpected ${e instanceof Error ? e.name : "error"}. Its message is not shown: this log is public. Nothing more was run.`,
  );
  process.exit(1);
};
process.on("uncaughtException", fail);
if (!Object.hasOwn(STEPS, step ?? ""))
  fail(
    new Stop(
      `Usage: node tools/deploy/job.mjs ${Object.keys(STEPS).join(" | ")}`,
    ),
  );
try {
  await STEPS[step](...args);
} catch (e) {
  fail(e);
}

// What each step of .github/workflows/deploy-db.yml does (docs/deploy.md §5.15); job.mjs runs them.
import { Stop } from "./stop.mjs";

const shaOrNull = (/** @type {string | undefined} */ s) =>
  /^[0-9a-f]{40}$/.test(s ?? "") ? /** @type {string} */ (s) : null;

const waits = (/** @type {string[]} */ reasons) =>
  [
    "## El deploy de la base espera su aprobación",
    "",
    "Producción sigue en la versión anterior y la base no cambió. Este commit puede borrar o reescribir datos que ya existen, o hace algo que el freno no conoce:",
    "",
    ...reasons.map((r) => `- ${r.replaceAll("`", "'")}`),
    "",
    "Para seguir: **Review deployments → hosted-db-approval → Approve and deploy**. Para no seguir: **Reject**. Qué revisar antes: `docs/deploy.md`, 5.15.",
    "",
  ].join("\n");

/** `hosted` opens the key: what is pending there, and the deploy's own steps. @typedef {{ github: Pick<typeof import("./github.mjs"), "approvedBy" | "ciPassed" | "lastDeployed">, hosted: (since: string | null) => Promise<{ pending: () => Promise<{ pending: string[], reasons: string[] }>, run: () => void }>, commit: () => string, write: (file: string, text: string) => void, say: (line: string) => void }} World */

/** @param {World} world */
export const steps = ({ github, hosted, commit, write, say }) => ({
  // Without the key: CI passed here, and nothing newer is deployed.
  ready: async (/** @type {string} */ output) => {
    const sha = commit();
    await github.ciPassed(sha);
    const last = github.lastDeployed(sha);
    write(output, `last=${last ?? ""}\n`);
    say(
      `CI passed on ${sha.slice(0, 8)}. Deployed last: ${last?.slice(0, 8) ?? "none by this workflow"}.`,
    );
  },
  /** With the key, read only. @param {string} since @param {string} output @param {string} summary */
  plan: async (since, output, summary) => {
    const base = await hosted(shaOrNull(since));
    const { pending, reasons } = await base.pending();
    write(
      output,
      `brake=${reasons.length ? "stop" : "clear"}\nreasons=${JSON.stringify(reasons)}\n`,
    );
    say(`Pending migrations: ${pending.join(", ") || "none"}.`);
    say(
      reasons.length
        ? `The brake stops this deploy:\n${reasons.join("\n")}`
        : "The brake lets it through.",
    );
    write(
      summary,
      reasons.length
        ? waits(reasons)
        : `Migraciones pendientes: ${pending.join(", ") || "ninguna"}. El freno no encontró nada que borre ni reescriba datos.\n`,
    );
  },
  approved: (/** @type {string} */ run, /** @type {string} */ owner) => {
    github.approvedBy(run, owner);
    say(`${owner} approved this run.`);
  },
  // Right before the key is used: a newer commit may have gone first meanwhile.
  current: () => {
    github.lastDeployed(commit());
    say("Nothing newer is deployed.");
  },
  /** With the key: only what the plan said, or what was approved. @param {string} since @param {string} allowed the plan's reasons */
  apply: async (since, allowed) => {
    const base = await hosted(shaOrNull(since));
    const { pending, reasons } = await base.pending();
    const known = JSON.parse(allowed);
    const extra = reasons.filter((r) => !known.includes(r));
    if (extra.length)
      throw new Stop(
        `The database is not as it was when this run looked. Nothing was run: Re-run all jobs looks again.\n${extra.join("\n")}`,
      );
    base.run();
    say(`Deployed. Migrations applied: ${pending.join(", ") || "none"}.`);
  },
});

/** What a step that ended badly may say: any error but a Stop could quote an address or a row, so its kind is all. @param {string | undefined} step @param {unknown} e */
export const lastWords = (step, e) =>
  e instanceof Stop
    ? e.message
    : `${step}: an unexpected ${e instanceof Error ? e.name : "error"}. Its message is not shown: this log is public. Nothing more was run.`;

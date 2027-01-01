// Cuts the sign-in e2e into CI's parts by the seconds each spec takes, not by count (docs/deploy.md §5.10).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pnpm } from "../pnpm.mjs";

const TIMES = fileURLToPath(new URL("./auth-e2e-times.json", import.meta.url));

/** Each spec in each project, and how many tests it has there, from Playwright's list. */
export function groupsOf(list) {
  const groups = new Map();
  const walk = (suite) => {
    for (const { file, tests } of suite.specs ?? [])
      for (const { projectName: project } of tests) {
        const key = `${project} ${file}`;
        const group = groups.get(key) ?? { project, file, tests: 0 };
        group.tests += 1;
        groups.set(key, group);
      }
    suite.suites?.forEach(walk);
  };
  walk(list);
  return [...groups.values()];
}

const mean = (all) =>
  all.length ? all.reduce((a, b) => a + b, 0) / all.length : undefined;

/** The groups in `of` parts, the longest first, each to the part with the least so far; a spec not measured yet takes its project's average. */
export function split(groups, of, times) {
  const all = Object.values(times);
  const each = ({ project, file }) =>
    times[file]?.[project] ??
    mean(all.flatMap((t) => t[project] ?? [])) ??
    mean(all.flatMap((t) => Object.values(t))) ??
    1;
  const parts = Array.from({ length: of }, () => ({
    groups: [],
    seconds: 0,
  }));
  const name = (g) => `${g.file} ${g.project}`;
  const costs = groups
    .map((group) => ({ group, cost: group.tests * each(group) }))
    .sort(
      (a, b) => b.cost - a.cost || (name(a.group) < name(b.group) ? -1 : 1),
    );
  for (const { group, cost } of costs) {
    const least = parts.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.groups.push(group);
    least.seconds += cost;
  }
  return parts;
}

/** What Playwright finds fewer tests of than the part holds, from the part's own list: it passes an empty one, and a test declared in a helper's file is found only beside a spec of its own. */
export function missing(mine, listed) {
  const found = new Map(
    listed.map((g) => [`${g.file} on ${g.project}`, g.tests]),
  );
  return mine.flatMap((g) => {
    const name = `${g.file} on ${g.project}`;
    const n = found.get(name) ?? 0;
    return n === g.tests ? [] : [`${name}: ${n} of its ${g.tests} tests`];
  });
}

const SECONDS = { ms: 0.001, s: 1, m: 60 };
const PASSED =
  /\u2713\s+\d+ \[([\w-]+)\] \u203a tests\/auth-e2e\/(\S+?):\d+:\d+ \u203a .* \(([\d.]+)(ms|s|m)\)$/gm;

/** What the runs' logs say each spec's tests take on average. */
export function timesOf(log) {
  const taken = {};
  for (const [, project, file, n, unit] of log.matchAll(PASSED))
    ((taken[file] ??= {})[project] ??= []).push(Number(n) * SECONDS[unit]);
  const sorted = (o, value) =>
    Object.fromEntries(
      Object.keys(o)
        .sort()
        .map((k) => [k, value(o[k])]),
    );
  return sorted(taken, (projects) =>
    sorted(projects, (all) => Number(mean(all)?.toFixed(1))),
  );
}

// `parts.mjs 3/10 <file>` writes that part's test list; `parts.mjs times <run> …` measures again, averaging runs of CI's: its machines differ in speed.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [what, where, ...more] = process.argv.slice(2);
  if (what === "times") {
    const gh = (...args) =>
      execFileSync("gh", ["api", ...args], {
        encoding: "utf8",
        maxBuffer: 2 ** 28,
      });
    const jobs = (run) =>
      gh(
        ...["--paginate", `repos/{owner}/{repo}/actions/runs/${run}/jobs`],
        ...[
          "--jq",
          '.jobs[] | select(.name | startswith("auth-e2e shard")) | .id',
        ],
      )
        .trim()
        .split("\n");
    const logs = [where, ...more]
      .flatMap(jobs)
      .map((id) =>
        gh(
          "--allow-escape-sequences",
          `repos/{owner}/{repo}/actions/jobs/${id}/logs`,
        ).replaceAll(/\u001b\[[0-9;]*m|\r/g, ""),
      );
    writeFileSync(
      TIMES,
      `${JSON.stringify(timesOf(logs.join("\n")), null, 2)}\n`,
    );
  } else {
    const [part, of] = what.split("/").map(Number);
    const listed = (...only) =>
      groupsOf(
        JSON.parse(
          String(
            pnpm(
              [
                ...["exec", "playwright", "test"],
                ...["-c", "playwright.auth.config.ts"],
                ...["--list", "--reporter=json", ...only],
              ],
              { encoding: "utf8", maxBuffer: 2 ** 28 },
            ),
          ),
        ),
      );
    const groups = listed();
    const { groups: mine, seconds } = split(
      groups,
      of,
      JSON.parse(readFileSync(TIMES, "utf8")),
    )[part - 1];
    writeFileSync(
      where,
      mine.map((g) => `[${g.project}] \u203a ${g.file}\n`).join(""),
    );
    const short = missing(mine, listed("--test-list", where));
    for (const s of short) console.error(`Not in this part's list: ${s}.`);
    if (short.length) process.exit(1);
    const tests = (all) => all.reduce((a, g) => a + g.tests, 0);
    console.log(
      `Part ${part} of ${of}: ${tests(mine)} of ${tests(groups)} tests, about ${Math.round(seconds)} s.`,
    );
  }
}

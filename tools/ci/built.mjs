// CI builds the app once: this says what its build was made of, and refuses it in a part that needs another (docs/deploy.md §5.10).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const STAMP = ".next/built.json";

// The values Next writes into the browser's code as it builds: public by name.
const publicValues = (/** @type {Record<string, string | undefined>} */ env) =>
  Object.fromEntries(
    Object.entries(env).filter(([k]) => k.startsWith("NEXT_PUBLIC_")),
  );

/** Why a build is not the one this run needs. @param {{ commit: string, values: Record<string, string | undefined> }} stamp @param {string} commit @param {Record<string, string | undefined>} env */
export function problems(stamp, commit, env) {
  const values = publicValues(env);
  const names = new Set([...Object.keys(stamp.values), ...Object.keys(values)]);
  return [
    ...(stamp.commit === commit
      ? []
      : [`built from ${stamp.commit}, and this run is ${commit}`]),
    ...[...names]
      .filter((k) => stamp.values[k] !== values[k])
      .sort()
      .map((k) => `built with another ${k}`),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (process.argv[2] === "stamp")
    writeFileSync(
      STAMP,
      JSON.stringify({ commit, values: publicValues(process.env) }),
    );
  else {
    const stamp = JSON.parse(readFileSync(STAMP, "utf8"));
    const wrong = problems(stamp, commit, process.env);
    for (const w of wrong) console.error(`Not this run's build: ${w}.`);
    if (wrong.length) process.exit(1);
    console.log(`This run's own build, from ${commit}.`);
  }
}

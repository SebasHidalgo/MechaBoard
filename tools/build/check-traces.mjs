// Fails the build when a server function traces the project's own files (docs/deploy.md §5.11).
import { resolve } from "node:path";
import { cliOnlyTraces, strayTraces } from "./traces.mjs";

const dist = resolve(process.env.NEXT_DIST_DIR || ".next");
let stray;
let cli;
try {
  stray = strayTraces(dist, process.cwd());
  cli = cliOnlyTraces(dist);
} catch (e) {
  console.error(`The trace check could not read the build: ${String(e)}`);
  process.exit(1);
}
if (stray.length) {
  console.error(
    `${stray.length} server function(s) carry the project's own files, so each deploys far more than it runs:`,
  );
  for (const { fn, files } of stray)
    console.error(
      `  ${fn}: ${files.slice(0, 5).join(", ")}${files.length > 5 ? `, and ${files.length - 5} more` : ""}`,
    );
  console.error(
    "Look for Turbopack's warning above (usually a file read whose path is built at run time) and remove its cause.",
  );
  process.exit(1);
}
if (cli.length) {
  console.error(
    `${cli.length} server function(s) carry a package only Prisma's CLI should run (the effect alert's reason, docs/deploy.md §5.11):`,
  );
  for (const { fn, packages } of cli)
    console.error(`  ${fn}: ${packages.join(", ")}`);
  process.exit(1);
}
console.log(
  "Server functions carry only dependencies and build output, none of Prisma's CLI.",
);

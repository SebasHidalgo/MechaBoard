// Says on a pull request what the deploy's brake will say after its merge (docs/deploy.md §5.15). It never fails: the merge waits for who reviews it, the deploy for Guillermo. node tools/ci/brake.mjs <base commit>
import { commitState, pendingOver } from "../deploy/pending.mjs";

const base = process.argv[2] ?? "";
if (!/^[0-9a-f]{40}$/.test(base) || /^0+$/.test(base)) {
  console.log("brake: no base commit to compare with.");
  process.exit(0);
}
const { pending, reasons } = pendingOver(commitState(base), base);
console.log(`brake: new migrations: ${pending.join(", ") || "none"}.`);
if (reasons.length)
  // GitHub reads one line: %0A is its line break.
  console.log(
    `::warning title=El deploy de la base va a esperar la aprobación de Guillermo::${reasons.join("%0A")}`,
  );
else console.log("brake: after the merge, the deploy goes through by itself.");

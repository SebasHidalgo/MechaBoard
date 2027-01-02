// Actions' logs are public and a failed statement can quote a row: only words this repository already holds come out (docs/deploy.md §5.15).

// The steps' own sentences, without the names and values they put in them.
const SAID = [
  "can't run in one transaction",
  "failed in an earlier deploy and is not marked rolled back",
  "differs from what this database applied",
  "is applied to this database but is not in prisma/migrations",
  "which is applied already: it would run after migrations written without it",
  "bootstrap: this database ran bootstrap",
  "which this checkout never built",
  "the database holds answers of Administración's this dataset does not",
  "a model keeps its make",
  "keep each in the dataset or merge it into another",
  "keep each make in the dataset",
  "Administración answered again over",
  "Missing or malformed environment variables",
];
// A connection that failed: Node's codes, and Postgres' for a login or a database refused.
const NO_ANSWER =
  /\b(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH)\b/;
// Written by tools/db/migrations.mjs after Postgres' words, which may quote a row that says the same: the last one is its own.
const WHERE =
  /\[SQLSTATE ([0-9A-Z]{5})((?:, (?:table|column|constraint) \w+)*)(?:, line (\d+))?\](?= Applied before it: | Nothing after it ran\.|\)\. Deploy it alone)/g;

/** Every message the repository's SQL raises: how to find it in an output, and how to say it without what fills it. @param {string} sql */
function raised(sql) {
  return [...sql.matchAll(/RAISE\s+EXCEPTION\s+'((?:[^']|'')*)'/gi)].flatMap(
    ([, quoted]) => {
      // «%%» is a percent sign of its own.
      const fixed = quoted
        .replaceAll("''", "'")
        .replaceAll("%%", "\u0000")
        .split("%")
        .map((f) => f.replaceAll("\u0000", "%"));
      // One made of its values says nothing, and would match anything.
      if (fixed.join("").trim().length < 12) return [];
      const found = fixed
        .map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("[\\s\\S]*?");
      return [{ found: new RegExp(found), said: fixed.join("…") }];
    },
  );
}

/** What may be said of a step that failed. @param {string} output all it wrote @param {{ migrations: string[], sql: string[] }} repo @param {boolean} [byPrisma] whether the step is Prisma's own command @returns {string[]} */
export function causes(output, { migrations, sql }, byPrisma = false) {
  const found = [];
  const failed = output.match(/(\d{14}_[a-z0-9_]+) failed/)?.[1];
  if (failed && migrations.includes(failed)) found.push(`migration ${failed}`);
  const at = [...output.matchAll(WHERE)].at(-1);
  if (at) {
    const names = [...at[2].matchAll(/(\w+) (\w+)/g)].filter(([, , name]) =>
      sql.some((s) => s.includes(name)),
    );
    found.push(
      [
        `SQLSTATE ${at[1]}`,
        ...names.map(([pair]) => pair),
        at[3] && `line ${at[3]} of its file`,
      ]
        .filter(Boolean)
        .join(", "),
    );
  }
  const prisma = byPrisma && output.match(/^Error: (P\d{4})\b/m)?.[1];
  if (prisma) found.push(`Prisma ${prisma}`);
  const silent = output.match(NO_ANSWER)?.[1];
  if (silent) found.push(`no connection (${silent})`);
  const rules = output.match(/^db:check-rls: (\d+) problem/m)?.[1];
  if (rules)
    found.push(
      `db:check-rls found ${rules} problem(s), not said here: the log is public`,
    );
  for (const s of SAID) if (output.includes(s)) found.push(`«${s}»`);
  for (const r of sql.flatMap(raised))
    if (r.found.test(output)) found.push(`«${r.said}»`);
  return [...new Set(found)];
}

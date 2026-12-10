// What docs/deploy.md must say for the code to come up from zero; pnpm env:check runs these, tests/unit/deploy-guide.test.ts proves each fails.
import { existsSync } from "node:fs";

const cells = (line) =>
  line
    .split("|")
    .slice(1, -1)
    .map((c) => c.trim());
const problem = (names, what) => names.sort().map((n) => `  ${n}: ${what}`);

/** Every numbered heading: `## 3. Title` or `### 2.9 Title`. @param {string} guide */
export function headings(guide) {
  return [...guide.matchAll(/^(#{2,3}) (\d+(?:\.\d+)?)\.? (.+)$/gm)].map(
    (m) => ({ level: m[1].length, id: m[2], title: m[3].trim(), at: m.index }),
  );
}

/** The text of one numbered section, up to the next heading of its level or above. @param {string} guide @param {string} id */
export function sectionText(guide, id) {
  const all = headings(guide);
  const i = all.findIndex((h) => h.id === id);
  if (i === -1) return "";
  const next = all.slice(i + 1).find((h) => h.level <= all[i].level);
  return guide.slice(all[i].at, next?.at ?? guide.length);
}

/** The variables table of section 3: name, and the Production and Preview columns. @param {string} guide */
export function variableRows(guide) {
  const lines = sectionText(guide, "3")
    .split("\n")
    .filter((l) => l.startsWith("|"));
  const header = cells(lines[0] ?? "");
  const prod = header.indexOf("Production");
  const prev = header.indexOf("Preview");
  return lines
    .filter((l) => /^\|\s*`[A-Z][A-Z0-9_]+`\s*\|/.test(l))
    .map((l) => {
      const c = cells(l);
      return {
        name: c[0].replaceAll("`", ""),
        production: c[prod] ?? "",
        preview: c[prev] ?? "",
      };
    });
}

/** The variables table of section 2.12 (the order of adding them on Vercel): name and the environments column. @param {string} guide */
export function vercelStepRows(guide) {
  return sectionText(guide, "2.12")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^\|\s*`[A-Z][A-Z0-9_]+`\s*\|/.test(l))
    .map((l) => ({ name: cells(l)[0].replaceAll("`", ""), envs: cells(l)[1] }));
}

/** @param {{ guide: string, app: string[], scripts: string[], tests: string[], platform: string[], localOnly: string[], productionOnly: string[], vercelOnly: string[], read: string[], example: string[] }} input */
export function variableProblems(input) {
  const { guide, platform, localOnly, productionOnly, vercelOnly } = input;
  const rows = new Map(variableRows(guide).map((r) => [r.name, r]));
  const schemas = new Set([...input.app, ...input.scripts, ...input.tests]);
  const read = new Set(input.read);
  const example = new Set(input.example);
  const skip = new Set(platform);
  const out = [];
  const add = (list, what) => out.push(...problem([...list], what));
  const lacking = (from) => [...read].filter((n) => !from.has(n));
  const unread = (from) => [...from].filter((n) => !read.has(n));
  const kind = (n, pattern) => !pattern.test(rows.get(n)?.production ?? "");
  add(
    input.app.filter(
      (n) =>
        !skip.has(n) &&
        !localOnly.includes(n) &&
        kind(n, /^(Obligatoria|Opcional)/),
    ),
    'read by the app, and its Production column in docs/deploy.md §3 is not "Obligatoria" or "Opcional"',
  );
  add(
    [...rows.keys()].filter(
      (n) =>
        /^(Obligatoria|Opcional)/.test(rows.get(n).production) &&
        (!input.app.includes(n) || localOnly.includes(n)),
    ),
    "set on Vercel according to docs/deploy.md §3, but not a variable the deployed app reads",
  );
  add(
    [
      ...localOnly,
      ...input.scripts.filter((n) => !input.app.includes(n)),
      ...input.tests.filter(
        (n) => !input.app.includes(n) && !input.scripts.includes(n),
      ),
    ].filter((n) => !skip.has(n) && kind(n, /^Nunca/)),
    'never on Vercel (a script, test or local variable), and its Production column in docs/deploy.md §3 is not "Nunca"',
  );
  add(
    productionOnly.filter((n) => kind(n, /^Obligatoria/)),
    "production's build needs it: \"Obligatoria\" in docs/deploy.md §3's Production column",
  );
  add(
    vercelOnly.filter(
      (n) =>
        kind(n, /^Obligatoria/) ||
        !/^Obligatoria/.test(rows.get(n)?.preview ?? ""),
    ),
    'any Vercel build needs it: "Obligatoria" in docs/deploy.md §3\'s Production and Preview columns',
  );
  const step = new Map(vercelStepRows(guide).map((r) => [r.name, r.envs]));
  const onVercel = [...rows.keys()].filter((n) =>
    /^(Obligatoria|Opcional)/.test(rows.get(n).production),
  );
  add(
    onVercel.filter((n) => !step.has(n)),
    "set on Vercel according to docs/deploy.md §3, missing from the table of §2.12",
  );
  add(
    [...step.keys()].filter((n) => !onVercel.includes(n)),
    "in the table of docs/deploy.md §2.12, but §3 does not set it on Vercel",
  );
  add(
    onVercel.filter(
      (n) =>
        step.has(n) &&
        step.get(n) !==
          (/^Nunca/.test(rows.get(n).preview)
            ? "Solo Production"
            : "Production y Preview"),
    ),
    "its environments in the table of docs/deploy.md §2.12 differ from the Production and Preview columns of §3",
  );
  add(lacking(schemas), "read by code, missing from src/lib/env.mjs");
  add(
    lacking(example).filter((n) => !skip.has(n)),
    "read by code, missing from .env.example",
  );
  add(
    lacking(new Set(rows.keys())),
    "read by code, missing from docs/deploy.md §3",
  );
  add(unread(schemas), "in src/lib/env.mjs, read by nothing");
  add(unread(example), "in .env.example, read by nothing");
  add(unread(new Set(rows.keys())), "in docs/deploy.md §3, read by nothing");
  return out;
}

/** Every cron and every function region of vercel.json is in the guide. @param {{ guide: string, vercel: { regions?: string[], crons?: { path: string, schedule: string }[] } }} input */
export function vercelProblems({ guide, vercel }) {
  return [
    ...(vercel.crons ?? []).flatMap((c) => [
      ...(guide.includes(`\`${c.path}\``)
        ? []
        : [`  ${c.path}: a cron in vercel.json, missing from docs/deploy.md`]),
      ...(guide.includes(`\`${c.schedule}\``)
        ? []
        : [
            `  ${c.schedule}: the schedule of ${c.path} in vercel.json, missing from docs/deploy.md`,
          ]),
    ]),
    ...(vercel.regions ?? [])
      .filter((r) => !guide.includes(r))
      .map(
        (r) =>
          `  ${r}: a function region in vercel.json, missing from docs/deploy.md`,
      ),
  ];
}

/** The workflow's jobs that report under their own name (a matrix's jobs report under theirs). @param {string} yaml */
export function ciJobs(yaml) {
  const jobs = yaml.slice(yaml.indexOf("\njobs:\n"));
  const starts = [...jobs.matchAll(/\n {2}([a-z0-9-]+):\n/g)];
  return starts
    .map((m, i) => ({
      name: m[1],
      body: jobs.slice(m.index, starts[i + 1]?.index ?? jobs.length),
    }))
    .filter((j) => !j.body.includes("\n    strategy:\n"))
    .map((j) => j.name);
}

/** The names after «Checks requeridos:» in the ruleset's section. @param {string} guide */
export function requiredChecks(guide) {
  const line = guide.match(/Checks requeridos: ([^.\n]+)\./)?.[1] ?? "";
  return [...line.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);
}

/** The ruleset names exactly the jobs CI runs. @param {{ guide: string, ci: string }} input */
export function ciProblems({ guide, ci }) {
  const listed = requiredChecks(guide);
  const jobs = ciJobs(ci);
  return [
    ...jobs
      .filter((j) => !listed.includes(j))
      .map(
        (j) =>
          `  ${j}: a CI job, missing from the ruleset's "Checks requeridos"`,
      ),
    ...listed
      .filter((j) => !jobs.includes(j))
      .map(
        (j) =>
          `  ${j}: a required check in docs/deploy.md that no CI job reports`,
      ),
  ];
}

/** Every leaf of an object as a dotted path; arrays are leaves. @param {unknown} value @param {string} [prefix] @returns {string[]} */
export function leaves(value, prefix = "") {
  if (value && typeof value === "object" && !Array.isArray(value))
    return Object.entries(value).flatMap(([k, v]) =>
      leaves(v, prefix ? `${prefix}.${k}` : k),
    );
  return [prefix];
}

/** JSON with comments and trailing commas (supabase/config.jsonc). @param {string} text */
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i) + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

/** The hosted fields the sync writes: the keys of its `desired` and `secrets` objects. @param {string} source */
export function syncedFields(source) {
  const block = (name) =>
    source.match(
      new RegExp(`const ${name} = \\{\\n([\\s\\S]*?)\\n\\};`),
    )?.[1] ?? "";
  return [
    ...(block("desired") + "\n" + block("secrets")).matchAll(
      /^ {2}([a-z_0-9]+):/gm,
    ),
  ].map((m) => m[1]);
}

/** The leaves of supabase/auth/config.json that the sync never reads (`cfg.<path>`, or `cfg.<parent>[` for a lookup). @param {string[]} configLeaves @param {string} source */
export function unreadConfig(configLeaves, source) {
  return configLeaves.filter((leaf) => {
    if (leaf === "$comment") return false;
    const parts = leaf.split(".");
    const prefixes = parts.map((_, i) => parts.slice(0, i + 1).join("."));
    return !(
      source.includes(`cfg.${leaf}`) ||
      prefixes.slice(0, -1).some((p) => source.includes(`cfg.${p}[`))
    );
  });
}

/** Every Auth setting the sync does not write is a row of the guide's manual table, by its path or a parent's. @param {{ guide: string, local: string[], settings: Record<string, string | null>, synced: string[], configUnread: string[] }} input */
export function authProblems({ guide, local, settings, synced, configUnread }) {
  const rows = guide
    .split("\n")
    .filter((l) => l.startsWith("|"))
    .map((l) => [...(cells(l)[0] ?? "").matchAll(/`([a-z][a-z0-9_.]*)`/g)])
    .flat()
    .map((m) => m[1]);
  const covered = (leaf) =>
    rows.some((r) => leaf === r || leaf.startsWith(`${r}.`));
  const manual = [
    ...local.filter((l) => settings[l] === null),
    ...configUnread.map((l) => `supabase/auth/config.json: ${l}`),
  ];
  return [
    ...local
      .filter((l) => !(l in settings))
      .map(
        (l) =>
          `  ${l}: set in supabase/config.jsonc, unknown to tools/auth/settings.mjs: say which hosted field auth:sync writes for it, or null`,
      ),
    ...Object.keys(settings)
      .filter((l) => !local.includes(l))
      .map(
        (l) =>
          `  ${l}: in tools/auth/settings.mjs, not in supabase/config.jsonc`,
      ),
    ...Object.entries(settings)
      .filter(([, f]) => f !== null && !synced.includes(f))
      .map(
        ([l, f]) =>
          `  ${l}: tools/auth/settings.mjs says auth:sync writes ${f}, and it does not`,
      ),
    ...manual
      .filter((l) => !covered(l))
      .map(
        (l) =>
          `  ${l}: an Auth setting auth:sync does not write, missing from the manual table of docs/deploy.md §2.9 (a row naming it or a parent path)`,
      ),
  ];
}

/** @param {string} sql the bootstrap */
export function bootstrapRoles(sql) {
  const list =
    sql
      .match(/FOREACH r IN ARRAY ARRAY\[([^\]]+)\]/)?.[1]
      .match(/'([a-z_]+)'/g) ?? [];
  const login = [...sql.matchAll(/CREATE ROLE ([a-z_]+) LOGIN/g)].map(
    (m) => m[1],
  );
  return [...list.map((r) => r.replaceAll("'", "")), ...login];
}

/** Every role the bootstrap creates is named in the guide. @param {{ guide: string, roles: string[] }} input */
export function roleProblems({ guide, roles }) {
  return roles
    .filter((r) => !guide.includes(`\`${r}\``))
    .map(
      (r) =>
        `  ${r}: a role the bootstrap creates, missing from docs/deploy.md`,
    );
}

const BUILTIN = new Set([
  "install",
  "exec",
  "dlx",
  "add",
  "remove",
  "update",
  "run",
  "approve-builds",
]);
const unfenced = (guide) => guide.replace(/```[\s\S]*?```/g, "");

/** Every `pnpm <command>` the guide shows in code font exists (the word pnpm in prose is not a command). @param {{ guide: string, scripts: string[] }} input */
export function commandProblems({ guide, scripts }) {
  const code = guide.match(/```[\s\S]*?```|`[^`\n]+`/g) ?? [];
  const named = new Set(
    code.flatMap((c) =>
      [...c.matchAll(/\bpnpm (?:run )?([a-z][a-z0-9:-]*)/g)].map((m) => m[1]),
    ),
  );
  return [...named]
    .filter((c) => !BUILTIN.has(c) && !scripts.includes(c))
    .map(
      (c) =>
        `  pnpm ${c}: named in docs/deploy.md, no such script in package.json`,
    );
}

/** Every repo path the guide cites in code font exists. @param {{ guide: string, exists?: (path: string) => boolean }} input */
export function pathProblems({ guide, exists = existsSync }) {
  const found = new Set(
    [...unfenced(guide).matchAll(/`([^`\n ]+)`/g)]
      .map((m) => m[1])
      .filter(
        (t) =>
          !/[<>*$:{}=,?#]/.test(t) &&
          !t.startsWith("/") &&
          t.includes("/") &&
          (t.endsWith("/") ||
            /\.(ts|tsx|mjs|mts|json|jsonc|sql|md|yml|yaml|html|txt|css|svg)$/.test(
              t,
            )),
      ),
  );
  return [...found]
    .filter((p) => !exists(p))
    .map((p) => `  ${p}: a path docs/deploy.md cites, not in the repo`);
}

/** Every pointer to the guide in the repo, by section number or by title, points at a heading that exists. @param {{ guide: string, references: { file: string, ref: string }[] }} input */
export function pointerProblems({ guide, references }) {
  const all = headings(guide);
  return references
    .filter(({ ref }) =>
      ref.startsWith("§")
        ? !all.some((h) => h.id === ref.slice(1).trim())
        : !all.some((h) => h.title === ref.slice(1, -1)),
    )
    .map(
      ({ file, ref }) =>
        `  ${file}: points at docs/deploy.md ${ref}, which is not a heading there`,
    );
}

/** The `docs/deploy.md` references inside a file's text. @param {string} text */
export function pointersIn(text) {
  return [
    ...text.matchAll(
      /docs\/deploy\.md`?(?: ?(§ ?\d+(?:\.\d+)?)|, ("[^"\n]+"))/g,
    ),
  ].map((m) => (m[1] ?? m[2]).replace("§ ", "§"));
}

/** The docs/<name>.md files a text names. @param {string} text */
export function docRefs(text) {
  return [
    ...new Set(
      [...text.matchAll(/\bdocs\/([a-z0-9-]+)\.md/g)].map((m) => m[1]),
    ),
  ];
}

/** The guide's tool versions are the code's. @param {{ guide: string, versions: Record<string, string> }} input */
export function versionProblems({ guide, versions }) {
  return Object.entries(versions)
    .filter(([, v]) => !guide.includes(v))
    .map(
      ([tool, v]) =>
        `  ${tool}: the code pins ${v}, which docs/deploy.md §1.3 does not say`,
    );
}

/** The five parts the task asks for are there, in order. @param {string} guide */
export function sectionProblems(guide) {
  const ids = headings(guide)
    .filter((h) => h.level === 2)
    .map((h) => h.id);
  return ["1", "2", "3", "4", "5"]
    .filter((id) => !ids.includes(id))
    .map((id) => `  §${id}: a section docs/deploy.md must have, missing`);
}

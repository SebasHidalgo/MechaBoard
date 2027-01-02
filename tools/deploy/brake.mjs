// What of a deploy could delete or rewrite rows that exist (docs/deploy.md §5.15). A list of what is safe: anything else stops.
import { statements, tokens } from "./statements.mjs";

/** @typedef {import("./statements.mjs").Token} Token @typedef {import("./statements.mjs").Statement} Statement */

const word = (/** @type {Token | undefined} */ t) =>
  t?.kind === "word" ? t.value : null;
const isName = (/** @type {Token | undefined} */ t) =>
  t?.kind === "word" || t?.kind === "name";
const sign = (/** @type {Token | undefined} */ t, /** @type {string} */ s) =>
  t?.kind === "sign" && t.value === s;
/** Whether the tokens from `at` are these words. @param {Token[]} t @param {number} at @param {string} phrase */
const says = (t, at, phrase) =>
  phrase.split(" ").every((w, i) => word(t[at + i]) === w);

/** A name with its schema, public's left out, and where it ends. @param {Token[]} t @param {number} at */
function nameAt(t, at) {
  if (!isName(t[at])) return null;
  let end = at + 1;
  while (sign(t[end], ".") && isName(t[end + 1])) end += 2;
  const name = t
    .slice(at, end)
    .filter((x) => x.kind !== "sign")
    .map((x) => x.value)
    .join(".")
    .replace(/^public\./, "");
  return { name, end };
}

/** Cut at the commas no parenthesis holds. @param {Token[]} t */
function parts(t) {
  const list = [/** @type {Token[]} */ ([])];
  let depth = 0;
  for (const x of t) {
    if (sign(x, "(") || sign(x, "[")) depth++;
    if (sign(x, ")") || sign(x, "]")) depth--;
    if (sign(x, ",") && !depth) list.push([]);
    else list.at(-1)?.push(x);
  }
  return list;
}

const UNKNOWN = "el freno no conoce esta sentencia";
/** Said with its own first words, to find it and judge it. @param {Statement} s */
const unknown = ({ sql }) =>
  `${UNKNOWN}: «${sql.replace(/\s+/g, " ").slice(0, 80)}»`;

// What only reads may say and call.
const WRITES = new Set(
  "insert update delete truncate merge drop create alter execute perform call copy grant revoke refresh lock set reset do import security comment cluster reindex vacuum analyze notify listen commit rollback nextval setval".split(
    " ",
  ),
);
const CALLS = new Set(
  "count min max sum string_agg array_agg format lower upper btrim trim left right length char_length coalesce nullif now clock_timestamp to_regclass to_regtype to_regnamespace num_nonnulls gen_random_uuid".split(
    " ",
  ),
);
const SYNTAX = new Set(
  "if elsif and or not in exists any all select where values as on over filter by when then else return using from join with array cast distinct having union loop end is numeric varchar char".split(
    " ",
  ),
);

/** The first call of a function that is not one of those, or null. @param {Token[]} t */
function callIn(t) {
  for (let i = 0; i < t.length; i++) {
    // «AS t (a, b)» names columns.
    if (!isName(t[i]) || !sign(t[i + 1], "(") || says(t, i - 1, "as")) continue;
    const w = word(t[i]) ?? "";
    if (SYNTAX.has(w) || (CALLS.has(w) && !sign(t[i - 1], "."))) continue;
    return `una llamada a ${t[i].value}()`;
  }
  return null;
}

/** One change of an ALTER TABLE: null when no row loses anything. @param {Token[]} a @param {string} table */
function changeOf(a, table) {
  const cascades = a.some((t) => word(t) === "cascade");
  // Its «ON DELETE CASCADE» says what later deletes do, not this deploy; its default runs for each row.
  if (says(a, 0, "add") && isName(a[1])) {
    const at = a.findIndex((t) => word(t) === "default");
    return at === -1 ? null : callIn(a.slice(at));
  }
  if (says(a, 0, "validate constraint")) return null;
  if (says(a, 0, "enable row level security") && a.length === 4) return null;
  if (says(a, 0, "force row level security") && a.length === 4) return null;
  if (says(a, 0, "drop constraint"))
    return cascades ? `DROP CONSTRAINT … CASCADE en ${table}` : null;
  if (says(a, 0, "drop")) {
    const at = says(a, 1, "column") ? 2 : 1;
    const name = a[says(a, at, "if exists") ? at + 2 : at]?.value ?? "";
    return `borra la columna ${table}.${name}`;
  }
  if (says(a, 0, "alter")) {
    const at = says(a, 1, "column") ? 2 : 1;
    const what = a.slice(at + 1);
    if (says(what, 0, "set default")) return null;
    if (what.length === 2 && says(what, 0, "drop default")) return null;
    if (what.length === 3 && says(what, 0, "set not null")) return null;
    if (what.length === 3 && says(what, 0, "drop not null")) return null;
    if (says(what, 0, "type") || says(what, 0, "set data type"))
      return `cambia el tipo de la columna ${table}.${a[at]?.value ?? ""}`;
  }
  return `${UNKNOWN} (ALTER TABLE ${table})`;
}

/** A DO block's code: null when all it does is check rows. @param {string} code */
function blockOf(code) {
  let t;
  try {
    t = tokens(code);
  } catch {
    return "un bloque DO que no se puede leer";
  }
  for (let i = 0; i < t.length; i++) {
    const table = says(t, i, "alter table") ? nameAt(t, i + 2) : null;
    if (table && says(t, table.end, "validate constraint")) {
      i = table.end + 2;
      continue;
    }
    const w = word(t[i]);
    if (w && WRITES.has(w)) return `un bloque DO con ${w.toUpperCase()}`;
  }
  const call = callIn(t);
  return call && `un bloque DO con ${call}`;
}

// Definitions, permissions and words: no row changes as they run.
const DEFINES = [
  /^create (or replace )?(function|trigger|policy) /,
  /^create (unique )?index /,
  /^create schema (if not exists )?\S+$/,
  /^create type \S+( \. \S+)? as enum /,
  /^alter type \S+( \. \S+)? add value /,
  /^alter function .* owner to \S+$/,
  /^alter default privileges /,
  /^(grant|revoke|comment on) /,
];
const DROPS = /^drop (function|trigger|policy|index|type) /;

/** Why one statement stops a deploy, or null. @param {Statement} s @param {Set<string>} made the tables this file created before it */
function reasonOf(s, made) {
  const t = s.tokens;
  const plain = t
    .map((x) => (x.kind === "word" || x.kind === "sign" ? x.value : "x"))
    .join(" ");
  if (DEFINES.some((r) => r.test(plain))) return null;
  if (DROPS.test(plain))
    return / cascade$/.test(plain) ? "un DROP … CASCADE" : null;
  if (says(t, 0, "create table")) {
    const at = says(t, 2, "if not exists") ? 5 : 2;
    const table = nameAt(t, at);
    let depth = 0;
    const end = t.findIndex((x, i) => {
      if (!table || i < table.end) return false;
      depth += sign(x, "(") ? 1 : sign(x, ")") ? -1 : 0;
      return !depth;
    });
    if (!table || !sign(t[table.end], "(") || end !== t.length - 1)
      return unknown(s);
    // One that may have been there already has rows of its own.
    if (at === 2) made.add(table.name);
    return null;
  }
  if (says(t, 0, "alter table")) {
    let at = says(t, 2, "if exists") ? 4 : 2;
    if (says(t, at, "only")) at++;
    const table = nameAt(t, at);
    if (!table) return unknown(s);
    const found = parts(t.slice(table.end)).map((a) => changeOf(a, table.name));
    return found.filter(Boolean).join("; ") || null;
  }
  if (says(t, 0, "insert into")) {
    const table = nameAt(t, 2);
    if (!table || !made.has(table.name))
      return `INSERT en ${table?.name ?? "una tabla"}, que ya existe`;
    const rest = t.slice(table.end);
    return rest.some((x) => WRITES.has(word(x) ?? ""))
      ? `un INSERT en ${table.name} que hace algo más`
      : callIn(rest);
  }
  if (says(t, 0, "do")) {
    const body = t[1];
    return body?.kind === "body" &&
      (t.length === 2 || (t.length === 4 && says(t, 2, "language plpgsql")))
      ? blockOf(body.value)
      : unknown(s);
  }
  const verb = word(t[0]);
  if (verb && ["update", "delete", "truncate", "drop"].includes(verb)) {
    const at = t.findIndex(
      (x, i) =>
        i > 0 &&
        !["from", "only", "table", "if", "exists"].includes(word(x) ?? ""),
    );
    return `${verb.toUpperCase()} en ${nameAt(t, at)?.name ?? "una tabla"}`;
  }
  return unknown(s);
}

/** @typedef {{ line: number, why: string }} Finding */

/** What a file about to run for the first time would do to rows that exist. @param {string} sql @param {Set<string>} [made] the tables the files before it in the same deploy created @returns {Finding[]} */
export function fileFindings(sql, made = new Set()) {
  let list;
  try {
    list = statements(sql);
  } catch (e) {
    return [
      {
        line: 1,
        why: `no se puede leer (${/** @type {Error} */ (e).message})`,
      },
    ];
  }
  return list.flatMap((s) => {
    const why = reasonOf(s, made);
    return why ? [{ line: s.line, why }] : [];
  });
}

const VERSION =
  /^select\u0001set_config\u0001sign\(\u0001text'app\.bootstrap_version'\u0001sign,\u0001text'\d{14}'\u0001sign,\u0001true\u0001sign\)$/;
const CALL = /\bapp"?\s*\.\s*"?([a-z_]\w*)"?\s*\(/g;

/** Each function of schema app, with all its definitions: what they say, and their SQL. @param {Statement[]} list */
function functionsOf(list) {
  /** @type {Map<string, { text: string, sql: string }>} */
  const found = new Map();
  for (const { tokens: t, text, sql } of list) {
    const at = [2, 4].find((n) =>
      says(t, 0, n === 2 ? "create function" : "create or replace function"),
    );
    const name = at && nameAt(t, at)?.name.match(/^app\.(.+)$/)?.[1];
    if (!name) continue;
    const one = found.get(name) ?? { text: "", sql: "" };
    found.set(name, { text: one.text + "\u0002" + text, sql: one.sql + sql });
  }
  return found;
}

/** The functions of schema app an SQL calls, and those they call. @param {string} sql @param {ReturnType<typeof functionsOf>} defined */
function callsIn(sql, defined, seen = new Set()) {
  for (const [, name] of sql.matchAll(CALL))
    if (!seen.has(name)) {
      seen.add(name);
      callsIn(defined.get(name)?.sql ?? "", defined, seen);
    }
  return seen;
}

/** What the bootstrap would do to rows that exist: it runs on every deploy, so a statement this database already ran, word for word and with the same functions, passes. @param {string} now @param {string | null} ran the file it ran last, null when nobody knows @returns {Finding[]} */
export function bootstrapFindings(now, ran) {
  let list;
  let before;
  try {
    list = statements(now);
    before = statements(ran ?? "");
  } catch (e) {
    return [
      {
        line: 1,
        why: `no se puede leer (${/** @type {Error} */ (e).message})`,
      },
    ];
  }
  const known = new Set(before.map((s) => s.text));
  const defined = functionsOf(list);
  const definedBefore = functionsOf(before);
  const made = new Set();
  return list.flatMap((s, i) => {
    if (i === 0 && s.text === "begin") return [];
    if (i === list.length - 1 && s.text === "commit") return [];
    if (VERSION.test(s.text)) return [];
    const why = reasonOf(s, made);
    if (!why) return [];
    if (!known.has(s.text)) return [{ line: s.line, why }];
    const changed = [...callsIn(s.sql, defined)].filter(
      (f) => defined.get(f)?.text !== definedBefore.get(f)?.text,
    );
    return changed.length
      ? [
          {
            line: s.line,
            why: `${why}, y cambió app.${changed.join(", app.")}`,
          },
        ]
      : [];
  });
}

// Postgres' SQL cut into statements and words, comments out, for the brake (docs/deploy.md §5.15). What it cannot read throws.

/** @typedef {{ kind: "word" | "name" | "text" | "body" | "sign", value: string, line: number, at: number, end: number }} Token */

/** `text` is the same for the same words, whatever their spacing and comments; `sql` is the file's. @typedef {{ line: number, tokens: Token[], text: string, sql: string }} Statement */

// What Postgres reads in its own way: a lone \r ends a comment, other scripts' letters and spaces, U&"…", names it decodes.
const STRANGE = /[^\t\n\f\x20-\x7e\u0080-\uffff]/;

const RULES = /** @type {[Token["kind"] | null, RegExp][]} */ ([
  [null, /[ \t\n\f]+|--[^\n]*/y],
  ["text", /[eE]'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'/y],
  ["name", /"(?:[^"]|"")+"/y],
  ["body", /\$([A-Za-z_]\w*)?\$[\s\S]*?\$\1\$/y],
  ["word", /(?![uU]&["'])[A-Za-z_][\w$]*/y],
  ["sign", /\d+(?:\.\d+)?|::|\$\d+|[-+*/<>=~!@#%^&|`?.,;:()[\]]/y],
]);

// Block comments nest in Postgres.
function commentEnd(/** @type {string} */ sql, /** @type {number} */ from) {
  let depth = 0;
  for (let i = from; i < sql.length; i++) {
    const two = sql.slice(i, i + 2);
    if (two !== "/*" && two !== "*/") continue;
    depth += two === "/*" ? 1 : -1;
    i++;
    if (!depth) return i + 1;
  }
  throw new Error("a comment is never closed");
}

const VALUE = {
  word: (/** @type {string} */ s) => s.toLowerCase(),
  name: (/** @type {string} */ s) => s.slice(1, -1).replaceAll('""', '"'),
  body: (/** @type {string} */ s) =>
    s.slice(s.indexOf("$", 1) + 1, s.lastIndexOf("$", s.length - 2)),
  text: (/** @type {string} */ s) => s,
  sign: (/** @type {string} */ s) => s,
};

/** @param {string} sql @returns {Token[]} */
export function tokens(sql) {
  /** @type {Token[]} */
  const found = [];
  let at = 0;
  let line = 1;
  if (STRANGE.test(sql)) throw new Error("it holds a control character");
  while (at < sql.length) {
    if (sql.startsWith("/*", at)) {
      const end = commentEnd(sql, at);
      line += sql.slice(at, end).split("\n").length - 1;
      at = end;
      continue;
    }
    const rule = RULES.find(([, r]) => {
      r.lastIndex = at;
      return r.test(sql);
    });
    if (!rule) throw new Error(`line ${line} can't be read`);
    const [kind, r] = rule;
    const raw = sql.slice(at, r.lastIndex);
    // Two strings in a row are one to Postgres, and the first says how the second is read.
    if (kind === "text" && found.at(-1)?.kind === "text")
      throw new Error(`line ${line} can't be read: two strings in a row`);
    if (kind)
      found.push({
        kind,
        value: VALUE[kind](raw),
        line,
        at,
        end: at + raw.length,
      });
    line += raw.split("\n").length - 1;
    at += raw.length;
  }
  return found;
}

/** @param {Token[]} list */
const textOf = (list) =>
  list
    .map(
      (t) =>
        `${t.kind === "word" || t.kind === "name" ? "" : t.kind}${t.value}`,
    )
    .join("\u0001");

/** @param {string} sql @returns {Statement[]} */
export function statements(sql) {
  /** @type {Token[][]} */
  const groups = [[]];
  for (const t of tokens(sql))
    if (t.kind === "sign" && t.value === ";") groups.push([]);
    else groups.at(-1)?.push(t);
  return groups
    .filter((g) => g.length)
    .map((g) => ({
      line: g[0].line,
      tokens: g,
      text: textOf(g),
      sql: sql.slice(g[0].at, g.at(-1)?.end),
    }));
}

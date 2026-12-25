import ts from "typescript";

// A comment's first and last line, and whether it stands on its own lines (no code before it).
type Found = { from: number; to: number; alone: boolean };

// Comments that stand alone on adjacent lines read as one: a block of them is one long comment.
function runs(found: Found[]) {
  const out: Found[] = [];
  for (const f of found.sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && last.alone && f.alone && f.from <= last.to + 1)
      last.to = Math.max(last.to, f.to);
    else out.push({ ...f });
  }
  return out;
}

const startsLine = (text: string, pos: number) =>
  /^\s*$/.test(text.slice(text.lastIndexOf("\n", pos - 1) + 1, pos));

// What any comment past one line leaves in the text: two lines in a row that start with one, or one left open on its line («**/*.js» opens none).
const MARK = /^[^\S\n]*\/[/*].*\n[^\S\n]*\/[/*]|(?<!\*)\/\*(?!.*\*\/)/m;

function scriptComments(name: string, text: string): Found[] {
  const kind = name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(
    name,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const seen = new Map<number, Found>();
  const line = (pos: number) =>
    file.getLineAndCharacterOfPosition(pos).line + 1;
  const take = (ranges: ts.CommentRange[] | undefined) => {
    for (const r of ranges ?? [])
      if (!seen.has(r.pos))
        seen.set(r.pos, {
          from: line(r.pos),
          to: line(r.end - 1),
          alone: startsLine(text, r.pos),
        });
  };
  const visit = (node: ts.Node) => {
    if (node.kind === ts.SyntaxKind.JsxText) return;
    take(ts.getLeadingCommentRanges(text, node.getFullStart()));
    take(ts.getTrailingCommentRanges(text, node.getEnd()));
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  // A shebang is not a comment.
  return [...seen.values()].filter(
    (c) => !(c.from === 1 && text.startsWith("#!")),
  );
}

// A line comment by its marker; one after code (outside a quoted string) stands alone only if the line is blank before it.
function lineComments(text: string, marker: string): Found[] {
  return text.split("\n").flatMap((l, i) => {
    let quoted = false;
    for (let at = 0; at < l.length; at++) {
      if (l[at] === "'") quoted = !quoted;
      if (!quoted && l.startsWith(marker, at) && !l.startsWith("#!", at))
        return [{ from: i + 1, to: i + 1, alone: !l.slice(0, at).trim() }];
    }
    return [];
  });
}

function blockComments(text: string): Found[] {
  const lineAt = (i: number) => text.slice(0, i).split("\n").length;
  return [...text.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => ({
    from: lineAt(m.index),
    to: lineAt(m.index + m[0].length - 1),
    alone: startsLine(text, m.index),
  }));
}

/** Each comment longer than one line, as "first-last" line numbers. */
export function longComments(name: string, text: string): string[] {
  let found: Found[];
  // Parsing is the slow part: only a file with the mark is parsed.
  if (/\.(m?[jt]sx?|mts)$/.test(name))
    found = MARK.test(text) ? scriptComments(name, text) : [];
  else if (name.endsWith(".sql")) found = lineComments(text, "--");
  else if (/\.(ya?ml|sh|py)$/.test(name)) found = lineComments(text, "#");
  else if (name.endsWith(".css")) found = blockComments(text);
  else return [];
  return runs(found)
    .filter((r) => r.to > r.from)
    .map((r) => `${r.from}-${r.to}`);
}

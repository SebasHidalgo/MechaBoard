import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// The guardian: errors are told apart by their class or their code (mapDbError in
// src/server/db/errors.ts), never by their text. Outside that file, `.message` may be shown,
// logged or passed on, but never tested, compared, branched on or kept in a variable for later.
// Nor is anything decided by matching what the person reads (copy): a reason code decides.
const ROOT = join(__dirname, "../..");
const SRC = join(ROOT, "src");
const MAPPER = "server/db/errors.ts";

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "generated"
        ? []
        : walk(join(dir, e.name))
      : /\.(m?js|tsx?)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

const COMPARE = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);
const TESTS = new Set([
  "test",
  "match",
  "matchAll",
  "includes",
  "startsWith",
  "endsWith",
  "search",
  "indexOf",
  "exec",
]);

const isMessage = (n: ts.Node) =>
  (ts.isPropertyAccessExpression(n) && n.name.text === "message") ||
  (ts.isElementAccessExpression(n) &&
    ts.isStringLiteralLike(n.argumentExpression) &&
    n.argumentExpression.text === "message");

// Walks out from a `.message` read to the statement holding it.
function decides(read: ts.Node): boolean {
  let child = read;
  for (let p = read.parent; p && !ts.isBlock(p) && !ts.isSourceFile(p);) {
    if (
      (ts.isIfStatement(p) ||
        ts.isSwitchStatement(p) ||
        ts.isWhileStatement(p) ||
        ts.isDoStatement(p)) &&
      p.expression === child
    )
      return true;
    if (ts.isConditionalExpression(p) && p.condition === child) return true;
    if (ts.isCaseClause(p) && p.expression === child) return true;
    if (ts.isBinaryExpression(p) && COMPARE.has(p.operatorToken.kind))
      return true;
    if (
      ts.isCallExpression(p) &&
      ts.isPropertyAccessExpression(p.expression) &&
      TESTS.has(p.expression.name.text)
    )
      return true;
    // Kept for later: what happens to it next is out of sight.
    if (ts.isVariableDeclaration(p) && p.initializer === child) return true;
    // A function's own result, or the end of the statement: nothing was decided.
    if (ts.isStatement(p) || ts.isFunctionLike(p)) return false;
    child = p;
    p = p.parent;
  }
  return false;
}

// Copy: two words or more, as a person reads them (accents included).
const PROSE = /[A-Za-zÀ-ÿ]+\s+[A-Za-zÀ-ÿ]+/;
const isCopy = (n: ts.Node) =>
  (ts.isStringLiteralLike(n) || ts.isRegularExpressionLiteral(n)) &&
  PROSE.test(n.text);
// Text that is not ours and carries no code: the exact literal, and why it is matched.
const ALLOWED_TEXT: Record<string, string> = {
  "THREE.Clock: This module has been deprecated":
    "a three.js console notice the brake story drops; three.js gives it no code",
};
// Copy compared with something, tested against it, or switched on.
function decidesByCopy(n: ts.Node): boolean {
  if (!isCopy(n)) return false;
  if ((n as ts.StringLiteral).text in ALLOWED_TEXT) return false;
  const p = n.parent;
  if (ts.isBinaryExpression(p) && COMPARE.has(p.operatorToken.kind))
    return true;
  if (ts.isCaseClause(p) && p.expression === n) return true;
  // x.startsWith("copy"), x.includes("copy")
  if (
    ts.isCallExpression(p) &&
    p.arguments.some((a) => a === n) &&
    ts.isPropertyAccessExpression(p.expression) &&
    TESTS.has(p.expression.name.text)
  )
    return true;
  // /copy/.test(x), "copy".includes(x)
  return (
    ts.isPropertyAccessExpression(p) &&
    p.expression === n &&
    TESTS.has(p.name.text) &&
    ts.isCallExpression(p.parent)
  );
}

/** The lines where a file decides something from an error's text, or from copy. */
function decisionsOnText(source: string, file = "file.tsx") {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const lines: number[] = [];
  const visit = (n: ts.Node) => {
    // `const { message } = e`: the text kept under any name, so out of sight from here on.
    // The property read, quoted or not; the binding's own name only when no property is named.
    const read = !ts.isBindingElement(n)
      ? ""
      : n.propertyName
        ? ts.isIdentifier(n.propertyName) ||
          ts.isStringLiteralLike(n.propertyName)
          ? n.propertyName.text
          : ""
        : ts.isIdentifier(n.name)
          ? n.name.text
          : "";
    const destructured =
      ts.isBindingElement(n) &&
      ts.isObjectBindingPattern(n.parent) &&
      read === "message";
    if (destructured || (isMessage(n) && decides(n)) || decidesByCopy(n))
      lines.push(sf.getLineAndCharacterOfPosition(n.getStart()).line + 1);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return lines;
}

// The two text mappers this replaced, verbatim (members.ts and accept.ts before R2).
const OLD_MEMBERS = `function translate(e: unknown): never {
  const text =
    e instanceof Error
      ? \`\${e.message} \${JSON.stringify((e as { meta?: unknown }).meta ?? "")}\`
      : "";
  if (/last_owner/.test(text)) throw new LastOwnerError();
  throw e;
}`;
const OLD_ACCEPT = `identityTransaction(fn).catch((e: unknown) => {
  const text = e instanceof Error ? e.message : "";
  if (/owned_shop_limit/.test(text)) throw new ShopLimitError();
  throw e;
});`;

describe("errors are told apart by code, never by text", () => {
  it.each([
    [
      "a regex over the message",
      "try {} catch (e) { if (/last_owner/.test(e.message)) throw new X(); }",
    ],
    [
      "the message kept, then tested",
      'const text = e instanceof Error ? e.message : "";\nif (/x/.test(text)) {}',
    ],
    ["a comparison", 'if (e.message === "last_owner") {}'],
    ["a string test", 'const hit = e.message.includes("23505");'],
    ["a branch", "const m = e.message ? 1 : 2;"],
    ["a switch", "switch (e.message) { default: }"],
    ["by key", 'if (e["message"].startsWith("x")) {}'],
    [
      "a destructured alias, tested later",
      "const { message: text } = e;\nif (/last_owner/.test(text)) {}",
    ],
    ["a destructured message", "const { message } = e;"],
    [
      "a quoted destructured name",
      'const { "message": text } = e;\nif (/expired/.test(text)) {}',
    ],
  ])("the guardian catches %s", (_, code) => {
    expect(decisionsOnText(code)).not.toEqual([]);
  });

  it.each([
    ["shown to the person", "return { ok: false, error: e.message };"],
    [
      "logged",
      'log("x", { detail: e instanceof Error ? e.message : "unknown" });',
    ],
    ["passed on", "throw new SendError(error.message);"],
    [
      "another property bound to the name message",
      'const { "code": message } = e;',
    ],
    ["a Zod issue's words", "out[key] ??= issue.message;"],
    [
      "returned by a callback",
      "const lines = issues.map((i) => `${i.path}: ${i.message}`);",
    ],
    [
      "inside a branch decided by something else",
      "if (e instanceof Refusal) return e.message;",
    ],
  ])("lets an error's text be %s", (_, code) => {
    expect(decisionsOnText(code)).toEqual([]);
  });

  // What the person reads is never what the code decides by: a reason code is.
  it.each([
    [
      "a heading picked by a message's start",
      'const h = problem?.startsWith("Usted ya es parte") ? 1 : 2;',
    ],
    ["a comparison with copy", 'if (text === "Este enlace no sirve") {}'],
    ["a regex over copy", "if (/ya fue usado/.test(problem)) {}"],
    ["a case on copy", 'switch (shown) { case "Ya está adentro": break; }'],
  ])("the guardian catches %s", (_, code) => {
    expect(decisionsOnText(code)).not.toEqual([]);
  });

  it.each([
    ["a comparison with a code", 'if (role === "owner") {}'],
    ["a prefix that is not copy", 'name.startsWith("$ACTION_");'],
    [
      "copy shown, not compared",
      'const p = <p>{"Su rol no permite esta acción."}</p>;',
    ],
  ])("lets through %s", (_, code) => {
    expect(decisionsOnText(code)).toEqual([]);
  });

  it("catches the two text mappers this replaced", () => {
    expect(decisionsOnText(OLD_MEMBERS)).toEqual([4]);
    expect(decisionsOnText(OLD_ACCEPT)).toEqual([2]);
  });

  const files = walk(SRC).filter((f) => relative(SRC, f) !== MAPPER);
  it("reads every source file", () => {
    expect(files.length).toBeGreaterThan(50);
  });
  for (const file of files)
    it(`${relative(SRC, file)}: decides nothing from an error's text`, () => {
      expect(decisionsOnText(readFileSync(file, "utf8"), file)).toEqual([]);
    });
});

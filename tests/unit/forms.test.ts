import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// `action` lets a form post before the scripts load; without it, it GETs its fields in the URL.
const SRC = join(__dirname, "../../src");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : e.name.endsWith(".tsx")
        ? [join(dir, e.name)]
        : [],
  );

// Each <form> without an `action` attribute, as "file:line".
function formsWithoutAction(file: string, text = readFileSync(file, "utf8")) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(source) === "form" &&
      !node.attributes.properties.some(
        (a) => ts.isJsxAttribute(a) && a.name.getText(source) === "action",
      )
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      found.push(`${relative(SRC, file)}:${line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// Through staleSafe, a page from an older version says so in its form, never on the error screen.
function actionsWithoutStaleSafe(
  file: string,
  text = readFileSync(file, "utf8"),
) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "useActionState"
    ) {
      const [action] = node.arguments;
      const wrapped =
        action &&
        ts.isCallExpression(action) &&
        ts.isIdentifier(action.expression) &&
        action.expression.text === "staleSafe";
      if (!wrapped) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        found.push(`${relative(SRC, file)}:${line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("forms", () => {
  it("the guardian catches an action that skips staleSafe", () => {
    const sample =
      "const [a] = useActionState(saveName, null);\n" +
      "const [b] = useActionState(staleSafe(saveName), null);\n";
    expect(actionsWithoutStaleSafe(join(SRC, "sample.tsx"), sample)).toEqual([
      "sample.tsx:1",
    ]);
  });

  it("every form's action goes through staleSafe", () => {
    expect(walk(SRC).flatMap((f) => actionsWithoutStaleSafe(f))).toEqual([]);
  });

  it("the guardian catches a form without an action", () => {
    const sample =
      "export const A = () => <form onSubmit={() => {}}><input name='x' /></form>;\n" +
      "export const B = (p: { go: () => void }) => <form action={p.go} />;\n";
    expect(formsWithoutAction(join(SRC, "sample.tsx"), sample)).toEqual([
      "sample.tsx:1",
    ]);
  });

  it("every form in src posts its action", () => {
    expect(walk(SRC).flatMap((f) => formsWithoutAction(f))).toEqual([]);
  });
});

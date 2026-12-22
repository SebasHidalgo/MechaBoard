import { globSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// The router keeps up to three pages in the document, two hidden (docs/design-system.md, "Ids"): an id written by hand is there twice once two of them carry it.

// A toast's id names the toast, not an element.
const TOASTS = new Set(["AnswerToast", "ToastGone"]);
// A section link's target, on a page with one address: nothing else may use these.
const TARGETS = ["aceptadas", "cerradas", "invitar", "pendientes"];
const REFS = new Set([
  "id",
  "htmlFor",
  "aria-controls",
  "aria-describedby",
  "aria-labelledby",
]);

function fixedIds(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const walk = (node: ts.Node) => {
    if (
      ts.isJsxAttribute(node) &&
      REFS.has(node.name.getText()) &&
      !TOASTS.has(node.parent.parent.tagName.getText())
    ) {
      const strings = (at: ts.Node) => {
        // A name given to a call, as in id("name"), or put after the page's own id is no fixed one.
        if (ts.isCallExpression(at)) return strings(at.expression);
        if (ts.isTemplateExpression(at) || ts.isElementAccessExpression(at))
          return;
        if (ts.isStringLiteral(at) && at.text) found.push(at.text);
        ts.forEachChild(at, strings);
      };
      if (node.initializer) strings(node.initializer);
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

describe("the app's ids", () => {
  const files = globSync(["src/app/(app)/**/*.tsx", "src/components/**/*.tsx"]);

  it("are each page's own (useId), but for a section link's target, there once", () => {
    expect(files.length).toBeGreaterThan(100);
    const fixed = files.flatMap((f) =>
      fixedIds(f).map((id) => ({ file: f.replaceAll("\\", "/"), id })),
    );
    expect(fixed.filter((f) => !TARGETS.includes(f.id))).toEqual([]);
    expect(fixed.map((f) => f.id).sort()).toEqual(TARGETS);
  });
});

import { globSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// A button that waits for its own answer is held with `pending` (Button), never `disabled`, which drops the keyboard's focus to the page's start (docs/design-system.md, "Confirmations and feedback"; F2-L).
const WAITS = /\b(pending|saving|sending|busy|loading)\b/i;

/** The buttons of a file disabled while something waits, as "Tag:line". */
function disabledWhileWaiting(text: string) {
  const file = ts.createSourceFile(
    "a.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      /button$/i.test(node.tagName.getText(file))
    )
      for (const a of node.attributes.properties)
        if (
          ts.isJsxAttribute(a) &&
          a.name.getText(file) === "disabled" &&
          WAITS.test(a.initializer?.getText(file) ?? "")
        )
          found.push(
            `${node.tagName.getText(file)}:${file.getLineAndCharacterOfPosition(a.getStart(file)).line + 1}`,
          );
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("a button that waits for its answer", () => {
  it("is found when it is disabled meanwhile", () => {
    expect(
      disabledWhileWaiting(
        "const a = (\n  <Button onClick={() => b > c} disabled={pending || !d}>\n    x\n  </Button>\n);",
      ),
    ).toEqual(["Button:2"]);
    expect(
      disabledWhileWaiting(
        "const a = <button disabled={!!sending} />;\nconst b = <PressButton pending={pending} />;\nconst c = <fieldset disabled={pending} />;",
      ),
    ).toEqual(["button:1"]);
  });

  it("is never disabled in the app", () => {
    const found = globSync("src/**/*.tsx").flatMap((f) => {
      const text = readFileSync(f, "utf8");
      return /disabled=\{/.test(text)
        ? disabledWhileWaiting(text).map((at) => `${f}:${at}`)
        : [];
    });
    expect(found).toEqual([]);
  });
});

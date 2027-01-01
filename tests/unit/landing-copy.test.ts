import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// What the site promises is what the app does: a customer accepts a reception (F2-H, F2-J3); nobody signs one.
describe("the landing's copy", () => {
  const DIR = "src/features/landing";
  const files = readdirSync(DIR).filter((f) => f.endsWith(".tsx"));
  it.each(files)("%s promises no signature", (file) => {
    expect(readFileSync(`${DIR}/${file}`, "utf8")).not.toMatch(
      /(?<!\p{L})firm(a|as|ar|an|ó)(?!\p{L})/iu,
    );
  });
});

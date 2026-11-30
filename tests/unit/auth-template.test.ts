import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";
import { color } from "@/lib/tokens";
import { FILLED, fillTemplate } from "../../tools/auth/template.mjs";

// One filled template for the hosted project (auth:sync) and the local stack (Mailpit).
const ROOT = join(__dirname, "../..");
const raw = readFileSync(
  join(ROOT, "supabase/auth/templates/code.html"),
  "utf8",
);

describe("the code email", () => {
  const html = fillTemplate(raw, ROOT);

  it("has every placeholder filled: the name and the colours", () => {
    expect(html).not.toMatch(/%[a-z-]+%/);
    expect(html).toContain(brand.name);
    expect(html).toContain(color.accent);
  });

  it("says not to reply, and where to write instead", () => {
    expect(html).toContain(
      `No responda a este correo. Para escribirnos: ${brand.email}.`,
    );
  });

  it("is the filled copy on the local stack", () => {
    const config = readFileSync(join(ROOT, "supabase/config.jsonc"), "utf8")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n");
    const paths = [...config.matchAll(/"content_path":\s*"([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(paths).toEqual([`./${FILLED}`, `./${FILLED}`]);
  });
});

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTRAST_PAIRS, contrastRatio } from "@/lib/contrast";
import { color, radius } from "@/lib/tokens";

const SRC = join(__dirname, "../../src");
const TOKENS_CSS = "app/globals.css";

const ALLOW: Record<string, string> = {
  [TOKENS_CSS]: "the token source",
  "lib/tokens.ts": "TS mirror of the tokens for three.js",
  "features/brake-story/look.ts": "three.js material colours, not UI",
  "features/brake-story/BrakeScene.tsx": "three.js light and material colours",
};

const RULES: [string, RegExp][] = [
  [
    "raw hex colour",
    /(?<![\w&/%]|href="|url\()#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi,
  ],
  ["colour function literal", /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi],
  [
    "numeric z-index",
    /z-index:\s*-?\d|zIndex:\s*-?\d|(?<![\w-])-?z-(?:\d|\[\d)/g,
  ],
  [
    "Tailwind default palette",
    /(?<![\w-])(?:[a-z]+:)*(?:bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|shadow|accent|caret|divide)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|white|black)\b/g,
  ],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(css|ts|tsx)$/.test(n) ? [p] : [];
  });
}

const css = readFileSync(join(SRC, TOKENS_CSS), "utf8");
function token(name: string) {
  const m = css.match(new RegExp(`${name}:[ \t\n]*(#[0-9a-f]{6})`, "i"));
  if (!m) throw new Error(`token ${name} not found`);
  return m[1].toLowerCase();
}

describe("tokens only", () => {
  const all = files(SRC);
  for (const f of all) {
    const rel = relative(SRC, f).split(sep).join("/");
    if (ALLOW[rel]) continue;
    it(rel, () => {
      const text = readFileSync(f, "utf8");
      const hits = RULES.flatMap(([name, re]) =>
        [...text.matchAll(re)].map((m) => {
          const line = text.slice(0, m.index).split("\n").length;
          return `${rel}:${line} ${name}: ${m[0]}`;
        }),
      );
      expect(hits).toEqual([]);
    });
  }
});

describe("TS mirror matches tokens.css", () => {
  for (const [k, v] of Object.entries(color)) {
    it(k, () => {
      expect(
        token(`--color-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`),
      ).toBe(v);
    });
  }
});

describe("TS radius mirror matches tokens.css", () => {
  for (const [k, v] of Object.entries(radius)) {
    it(k, () => {
      expect(css).toContain(`--radius-${k}: ${v};`);
    });
  }
});

describe("WCAG AA contrast", () => {
  for (const [fg, bg, min] of CONTRAST_PAIRS) {
    it(`${fg} on ${bg} ≥ ${min}`, () => {
      expect(contrastRatio(token(fg), token(bg))).toBeGreaterThanOrEqual(min);
    });
  }
});

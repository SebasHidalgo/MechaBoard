import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const css = readFileSync(join(__dirname, "../../src/app/globals.css"), "utf8");
const sizes = [...css.matchAll(/^\s*--text-([a-z0-9-]+):/gm)]
  .map((m) => m[1])
  .filter((s) => !s.includes("--"));

describe("cn keeps colours next to our font sizes", () => {
  for (const size of sizes)
    it(`text-${size}`, () => {
      expect(cn("text-accent", `text-${size}`)).toBe(
        `text-accent text-${size}`,
      );
    });
});

describe("every Button keeps its text colour", () => {
  const variants = ["primary", "ink", "outline", "ghost", "destructive"];
  const sizesB = ["sm", "md", "lg", "icon"];
  for (const variant of variants)
    for (const size of sizesB)
      it(`${variant} ${size}`, () => {
        // Button renders cn(buttonVariants(...)).
        const cls = cn(
          buttonVariants({ variant: variant as "ink", size: size as "md" }),
        ).split(" ");
        // A colour class (text-<token>) survives the merge with the size class.
        expect(
          cls.some((c) =>
            /^text-(ink|accent|primary-foreground|danger-ink)$/.test(c),
          ),
        ).toBe(true);
      });
});

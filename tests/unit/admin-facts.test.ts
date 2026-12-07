import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Facts } from "@/app/(app)/admin/(panel)/parts";

// E3: a count read from a list that stops at its cap never reads as the whole total.
const shown = (value: number, cap?: number) =>
  renderToStaticMarkup(
    createElement(Facts, { items: [{ value, label: "talleres", cap }] }),
  ).match(/<dd[^>]*>([^<]*)<\/dd>/)?.[1];

describe("Administración's counts", () => {
  it("say the number while the list is whole", () => {
    expect(shown(42, 500)).toBe("42");
    expect(shown(7)).toBe("7");
  });

  it("say «500+» once the list reaches its cap", () => {
    expect(shown(500, 500)).toBe("500+");
  });
});

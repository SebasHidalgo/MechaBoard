import { describe, expect, it } from "vitest";
import { loaderScript } from "../../src/features/landing/loader";

describe("the landing's loader script", () => {
  const script = loaderScript();

  it("is «La persiana», on every environment, production included", () => {
    expect(script).toContain("ldr-slats");
    expect(script).toContain("ldr-sign");
    expect(script).toContain("Abierto");
  });

  // E3: it plays on every load of the page, so it remembers nothing.
  it("keeps nothing in the browser", () => {
    for (const gone of [
      "sessionStorage",
      "localStorage",
      "mb-persiana",
      "cookie",
    ])
      expect(script).not.toContain(gone);
  });

  it("has no selector, no replay, no address choice and no other option", () => {
    for (const gone of [
      "ldr-pick",
      "Repetir",
      "loader=",
      '"loader"',
      "localStorage",
      "mb-loader",
      "pila",
      "placa",
      "pizarra",
      "ldr-chat",
    ])
      expect(script).not.toContain(gone);
  });

  it("never closes its own script tag", () => {
    expect(script).not.toMatch(/<\/script/i);
    expect(script).not.toContain("</");
  });
});

import { describe, expect, it } from "vitest";
import { loaderScript } from "../../src/features/landing/loader";

describe("the landing's loader script", () => {
  it("is never rendered on production", () => {
    expect(loaderScript("production")).toBeNull();
  });

  it.each(["preview", "development", undefined])(
    "is rendered on %s, with the five options",
    (env) => {
      const script = loaderScript(env);
      expect(script).toContain("mb-loader");
      for (const id of ["pila", "placa", "pizarra", "check", "persiana"])
        expect(script).toContain(`"${id}"`);
    },
  );

  it("never closes its own script tag", () => {
    expect(loaderScript("preview")).not.toMatch(/<\/script/i);
    expect(loaderScript("preview")).not.toContain("</");
  });
});

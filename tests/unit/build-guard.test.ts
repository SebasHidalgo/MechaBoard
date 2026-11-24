import { afterEach, describe, expect, it, vi } from "vitest";

const load = async () => {
  vi.resetModules();
  return import("../../next.config");
};

describe("build guard", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("refuses the test hook on a production deploy", async () => {
    vi.stubEnv("NEXT_PUBLIC_BRAKE_TEST", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(load()).rejects.toThrow(/NEXT_PUBLIC_BRAKE_TEST/);
  });

  it("allows the test hook on previews and CI", async () => {
    vi.stubEnv("NEXT_PUBLIC_BRAKE_TEST", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    await expect(load()).resolves.toBeDefined();
  });

  it("allows production without the hook", async () => {
    vi.stubEnv("NEXT_PUBLIC_BRAKE_TEST", "");
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(load()).resolves.toBeDefined();
  });
});

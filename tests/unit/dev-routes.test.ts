import { describe, expect, it } from "vitest";
import {
  devRoutesEnabled,
  isDevRoute,
  openOnPreview,
} from "../../src/lib/dev-routes";

describe("dev routes", () => {
  it("are off without the flag", () => {
    expect(devRoutesEnabled({})).toBe(false);
    expect(devRoutesEnabled({ ENABLE_DEV_ROUTES: "0" })).toBe(false);
  });

  it("are on with the flag outside production", () => {
    expect(devRoutesEnabled({ ENABLE_DEV_ROUTES: "1" })).toBe(true);
    expect(
      devRoutesEnabled({ ENABLE_DEV_ROUTES: "1", VERCEL_ENV: "preview" }),
    ).toBe(true);
  });

  it("are always off on Vercel production", () => {
    expect(
      devRoutesEnabled({ ENABLE_DEV_ROUTES: "1", VERCEL_ENV: "production" }),
    ).toBe(false);
  });

  it("match only the dev paths", () => {
    expect(isDevRoute("/dev")).toBe(true);
    expect(isDevRoute("/dev/error-global")).toBe(true);
    expect(isDevRoute("/design")).toBe(true);
    expect(isDevRoute("/designs")).toBe(false);
    expect(isDevRoute("/")).toBe(false);
  });

  it("open one page on a preview without the flag, and nothing in production", () => {
    const open = (path: string, VERCEL_ENV?: string) =>
      openOnPreview(path, { VERCEL_ENV });
    expect(open("/design/danos", "preview")).toBe(true);
    for (const path of ["/design", "/design/danos/x", "/dev/error"])
      expect(open(path, "preview"), path).toBe(false);
    expect(open("/design/danos", "production")).toBe(false);
    expect(open("/design/danos")).toBe(false);
  });
});

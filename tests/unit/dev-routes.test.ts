import { describe, expect, it } from "vitest";
import {
  devRoutesEnabled,
  isDevRoute,
  isPrototype,
  prototypeOpen,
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
    expect(isDevRoute("/design/dibujos")).toBe(true);
    expect(isDevRoute("/designs")).toBe(false);
    expect(isDevRoute("/")).toBe(false);
  });

  it("F3's prototype is off in production alone", () => {
    expect(isPrototype("/prototipo/f3/pizarra")).toBe(true);
    expect(isPrototype("/prototipos")).toBe(false);
    expect(prototypeOpen({ VERCEL_ENV: "production" })).toBe(false);
    expect(
      prototypeOpen({ VERCEL_ENV: "production", ENABLE_DEV_ROUTES: "1" }),
    ).toBe(false);
    expect(prototypeOpen({ VERCEL_ENV: "preview" })).toBe(true);
    expect(prototypeOpen({})).toBe(true);
  });
});

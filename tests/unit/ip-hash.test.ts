import { afterEach, describe, expect, it, vi } from "vitest";
import { hashEmail, hashIp } from "@/server/ip";

afterEach(() => vi.unstubAllEnvs());

const env = (vars: Record<string, string>) => {
  for (const k of ["IP_HASH_SALT", "VERCEL_ENV", "PILOT_FAKE"])
    vi.stubEnv(k, vars[k] ?? "");
};

describe("the keyed hashes behind the sign-in and pilot limits", () => {
  it("work on a developer's machine without a salt, so a fresh clone signs in", () => {
    env({});
    expect(hashIp("10.0.0.1")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIp("10.0.0.1")).toBe(hashIp("10.0.0.1"));
    expect(hashEmail("A@B.cr")).toBe(hashEmail("a@b.cr"));
  });

  it("need the salt on Vercel", () => {
    env({ VERCEL_ENV: "preview" });
    expect(() => hashIp("10.0.0.1")).toThrow(/IP_HASH_SALT is not set/);
  });

  it("ignore the e2e fake on Vercel, so a preview never signs with the public test salt", () => {
    env({ VERCEL_ENV: "preview", PILOT_FAKE: "1" });
    expect(() => hashIp("10.0.0.1")).toThrow(/IP_HASH_SALT is not set/);
    env({
      VERCEL_ENV: "preview",
      PILOT_FAKE: "1",
      IP_HASH_SALT: "s".repeat(64),
    });
    const faked = hashIp("10.0.0.1");
    env({ VERCEL_ENV: "preview", IP_HASH_SALT: "s".repeat(64) });
    expect(hashIp("10.0.0.1")).toBe(faked);
  });

  it("count an IPv6 address by its /64, as one person's network, and an IPv4 one whole", () => {
    env({});
    expect(hashIp("2001:db8:1:2::1")).toBe(hashIp("2001:db8:1:2:ffff::9"));
    expect(hashIp("2001:0db8:0001:0002:0:0:0:1")).toBe(
      hashIp("2001:db8:1:2::1"),
    );
    expect(hashIp("2001:db8:1:2::1")).not.toBe(hashIp("2001:db8:1:3::1"));
    expect(hashIp("::ffff:10.0.0.1")).toBe(hashIp("10.0.0.1"));
    expect(hashIp("10.0.0.1")).not.toBe(hashIp("10.0.0.2"));
  });

  it("use the salt when it is set", () => {
    env({ IP_HASH_SALT: "s".repeat(64) });
    const salted = hashIp("10.0.0.1");
    env({});
    expect(hashIp("10.0.0.1")).not.toBe(salted);
  });
});

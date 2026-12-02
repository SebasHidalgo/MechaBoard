import { describe, expect, it } from "vitest";
import { appUrl } from "@/lib/app-url";
import { appEnv } from "@/lib/env.mjs";

// Every absolute link the app makes starts here, never at the request's Host header.
describe("the app's address", () => {
  it("is APP_URL when set, even on Vercel", () => {
    expect(
      appUrl({
        APP_URL: "https://www.mechaboard.com",
        VERCEL_ENV: "production",
        VERCEL_BRANCH_URL: "mechaboard-git-main-equipo.vercel.app",
      }),
    ).toBe("https://www.mechaboard.com");
  });

  it("drops a trailing slash or path from APP_URL", () => {
    expect(appUrl({ APP_URL: "https://www.mechaboard.com/" })).toBe(
      "https://www.mechaboard.com",
    );
  });

  it("is the branch's address on a Vercel preview", () => {
    expect(
      appUrl({
        VERCEL_ENV: "preview",
        VERCEL_BRANCH_URL: "mechaboard-git-mechaboard-equipo.vercel.app",
      }),
    ).toBe("https://mechaboard-git-mechaboard-equipo.vercel.app");
  });

  it("is this machine otherwise", () => {
    expect(appUrl({})).toBe("http://localhost:3000");
  });
});

const base = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  DATABASE_URL: "postgresql://u@127.0.0.1:5432/db",
};
const vercel = {
  ...base,
  RESEND_API_KEY: "re_x",
  LEAD_NOTIFY_EMAIL: "avisos@example.com",
  IP_HASH_SALT: "x".repeat(32),
};

describe("APP_URL", () => {
  it("stops a production build when missing", () => {
    expect(() => appEnv({ ...vercel, VERCEL_ENV: "production" })).toThrow(
      /APP_URL: missing/,
    );
    // Production needs more (tests/unit/env.test.ts); APP_URL, once given, is no longer named.
    const said = (() => {
      try {
        appEnv({
          ...vercel,
          VERCEL_ENV: "production",
          APP_URL: "https://www.mechaboard.com",
        });
        return "";
      } catch (e) {
        return String(e);
      }
    })();
    expect(said).not.toMatch(/APP_URL/);
  });

  it("is optional on previews and locally", () => {
    expect(() => appEnv({ ...vercel, VERCEL_ENV: "preview" })).not.toThrow();
    expect(() => appEnv(base)).not.toThrow();
  });

  it("must be an http(s) address", () => {
    expect(() => appEnv({ ...base, APP_URL: "www.mechaboard.com" })).toThrow(
      /APP_URL/,
    );
  });
});

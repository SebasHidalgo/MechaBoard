import { describe, expect, it } from "vitest";
import { fillLocal } from "../../tools/local/env-local.mjs";

// pnpm local:start on an existing .env.local adds the local stack's addresses it lacks, and never
// changes a line someone wrote; a remote address left in it is named, for the person to delete.
const stack = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:41321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local",
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:41322/postgres",
  DIRECT_URL: "postgresql://postgres:postgres@127.0.0.1:41322/postgres",
};

describe("fillLocal", () => {
  it("adds every missing address and keeps the other lines", () => {
    const r = fillLocal("RESEND_API_KEY=re_x\nBLENDER_BIN=C:/b.exe\n", stack);
    expect(r.added).toEqual(Object.keys(stack));
    expect(r.text).toMatch(/^RESEND_API_KEY=re_x\nBLENDER_BIN=C:\/b\.exe\n/);
    for (const [k, v] of Object.entries(stack))
      expect(r.text).toContain(`${k}=${v}`);
  });

  it("changes nothing that is already there", () => {
    const text = Object.entries(stack)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");
    expect(fillLocal(text, stack)).toEqual({
      text,
      added: [],
      remote: [],
      hosted: [],
    });
  });

  it("names the hosted project's secrets left in it, which belong in .env.hosted", () => {
    const text =
      "SUPABASE_ACCESS_TOKEN=sbp_x\nGOOGLE_OAUTH_CLIENT_ID=x.apps.googleusercontent.com\nGOOGLE_OAUTH_CLIENT_SECRET=secret-xyz\nRESEND_SMTP_KEY=re_x\nRESEND_API_KEY=re_y\nHOSTED_DEPLOY_REF=abcdefghijklmnopqrst\n";
    const r = fillLocal(text, stack);
    expect(r.hosted).toEqual([
      "SUPABASE_ACCESS_TOKEN",
      "GOOGLE_OAUTH_CLIENT_ID",
      "GOOGLE_OAUTH_CLIENT_SECRET",
      "RESEND_SMTP_KEY",
      "HOSTED_DEPLOY_REF",
    ]);
    expect(r.text.startsWith(text)).toBe(true);
  });

  it("names an address that still points elsewhere, and leaves it alone", () => {
    const text =
      'DATABASE_URL="postgresql://postgres.abcdefghijklmnopqrst:x@pooler.supabase.invalid:6543/postgres"\n';
    const r = fillLocal(text, stack);
    expect(r.remote).toEqual(["DATABASE_URL"]);
    expect(r.text.startsWith(text)).toBe(true);
    expect(r.added).not.toContain("DATABASE_URL");
  });

  it("adds Auth's URL and key together, never one beside another project's other", () => {
    const r = fillLocal(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_hosted\n",
      stack,
    );
    expect(r.added).not.toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(r.remote).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  });
});

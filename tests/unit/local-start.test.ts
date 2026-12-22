import { describe, expect, it } from "vitest";
import { fillLocal } from "../../tools/local/env-local.mjs";

// What pnpm local:start does to an existing .env.local.
const stack = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:25321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local",
  DATABASE_URL:
    "postgresql://mechaboard_runtime:mechaboard-runtime-local@127.0.0.1:25322/postgres",
  DIRECT_URL: "postgresql://postgres:postgres@127.0.0.1:25322/postgres",
  MAILPIT_URL: "http://127.0.0.1:25324",
};

describe("fillLocal", () => {
  it("adds every missing address and keeps the other lines", () => {
    const r = fillLocal(
      "RESEND_API_KEY=re_x\nHOSTED_ENV_FILE=C:/h.env\n",
      stack,
    );
    expect(r.added).toEqual(Object.keys(stack));
    expect(r.text).toMatch(
      /^RESEND_API_KEY=re_x\nHOSTED_ENV_FILE=C:\/h\.env\n/,
    );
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
      moved: [],
      notRuntime: [],
      remote: [],
      hosted: [],
    });
  });

  it("moves a DATABASE_URL that logs the app in as the local stack's owner to the runtime role", () => {
    const auth = `NEXT_PUBLIC_SUPABASE_URL=${stack.NEXT_PUBLIC_SUPABASE_URL}
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}
`;
    const r = fillLocal(
      `${auth}DATABASE_URL=${stack.DIRECT_URL}
DIRECT_URL=${stack.DIRECT_URL}
MAILPIT_URL=${stack.MAILPIT_URL}
`,
      stack,
    );
    expect(r).toMatchObject({ moved: ["DATABASE_URL"], added: [] });
    expect(r.text).toBe(
      `${auth}DATABASE_URL=${stack.DATABASE_URL}
DIRECT_URL=${stack.DIRECT_URL}
MAILPIT_URL=${stack.MAILPIT_URL}
`,
    );
  });

  it("moves it however the owner's address is written (localhost, its parameters)", () => {
    const r = fillLocal(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:25322/postgres?connect_timeout=5\n",
      stack,
    );
    expect(r.moved).toEqual(["DATABASE_URL"]);
    expect(r.text).toContain(`DATABASE_URL=${stack.DATABASE_URL}\n`);
  });

  it("names a local DATABASE_URL that logs in as another role, and leaves it alone", () => {
    const text =
      "DATABASE_URL=postgresql://someone:pw@127.0.0.1:25322/postgres\n";
    const r = fillLocal(text, stack);
    expect(r).toMatchObject({ moved: [], notRuntime: ["DATABASE_URL"] });
    expect(r.text.startsWith(text)).toBe(true);
  });

  // F1-L moved the stack off 4132x, inside Linux's ephemeral range.
  it("moves the stack's addresses on its earlier ports to its current ones", () => {
    const text = `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:41321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}
DATABASE_URL=postgresql://mechaboard_runtime:mechaboard-runtime-local@localhost:41322/postgres
DIRECT_URL=postgresql://postgres:postgres@127.0.0.1:41322/postgres
MAILPIT_URL=${stack.MAILPIT_URL}
RESEND_API_KEY=re_x
`;
    const r = fillLocal(text, stack);
    expect(r).toMatchObject({
      moved: ["NEXT_PUBLIC_SUPABASE_URL", "DATABASE_URL", "DIRECT_URL"],
      added: [],
      remote: [],
    });
    expect(r.text)
      .toBe(`NEXT_PUBLIC_SUPABASE_URL=${stack.NEXT_PUBLIC_SUPABASE_URL}
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}
DATABASE_URL=${stack.DATABASE_URL}
DIRECT_URL=${stack.DIRECT_URL}
MAILPIT_URL=${stack.MAILPIT_URL}
RESEND_API_KEY=re_x
`);
  });

  it("leaves a local address on another port alone", () => {
    const text =
      "DIRECT_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres\n";
    expect(fillLocal(text, stack).moved).toEqual([]);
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

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import pg from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inviteMember } from "@/server/modules/shops/members";
import seed from "../../prisma/seed.json";

// Only Supabase's exchange is stubbed: a person with a profile and a shop lands on this site.
const claims = vi.hoisted(() => ({
  sub: "",
  email: undefined as string | undefined,
  name: undefined as string | undefined,
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      exchangeCodeForSession: async () => ({ error: null }),
      getClaims: async () => ({
        data: {
          claims: {
            sub: claims.sub,
            email: claims.email,
            user_metadata: claims.name ? { full_name: claims.name } : {},
          },
        },
      }),
    },
  }),
}));

describe("the OAuth callback", () => {
  it.each(["/x/..//evil.example", "//evil.example", "https://evil.example"])(
    "with a profile and a membership, next=%s redirects to /app on this site",
    async (next) => {
      claims.sub = seed.profiles[0].id;
      const { GET } = await import("@/app/auth/callback/route");
      const url = `http://127.0.0.1:3000/auth/callback?code=sample&next=${encodeURIComponent(next)}`;
      const answer = await GET(new NextRequest(url));
      // Relative keeps the browser's host; 303, since WebKit would resend a 307 with the sign-in's POST.
      expect(answer.headers.get("location")).toBe("/app");
      expect(answer.status).toBe(303);
    },
  );
});

describe("Google's name in the callback (R2)", () => {
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  const people: string[] = [];
  afterAll(async () => {
    await db.query("DELETE FROM profiles WHERE id = ANY($1)", [people]);
    await db.end();
  });
  const signIn = async (next: string) => {
    const id = randomUUID();
    people.push(id);
    Object.assign(claims, {
      sub: id,
      email: `google+${id}@gmail.com`,
      name: "Ñ Google Callback",
    });
    const { GET } = await import("@/app/auth/callback/route");
    await GET(
      new NextRequest(
        `http://127.0.0.1:3000/auth/callback?code=sample&next=${encodeURIComponent(next)}`,
      ),
    );
    return (await db.query("SELECT 1 FROM profiles WHERE id = $1", [id]))
      .rowCount;
  };

  it("makes a profile on the way to a live team link, and none for a dead one", async () => {
    const { id, token } = await inviteMember(
      {
        profileId: seed.profiles[0].id,
        shopId: seed.shops[0].id,
        role: "owner",
      },
      "mechanic",
    );
    expect(await signIn("/invitacion/no-existe")).toBe(0);
    expect(await signIn(`/invitacion/${token}`)).toBe(1);
    await db.query("DELETE FROM invitations WHERE id = $1", [id]);
  });
});

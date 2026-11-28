import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import seed from "../../prisma/seed.json";

// The Google callback route itself, with only Supabase's exchange stubbed: a person with a profile
// and a shop lands on this site, whatever `next` says.
const claims = vi.hoisted(() => ({ sub: "" }));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      exchangeCodeForSession: async () => ({ error: null }),
      getClaims: async () => ({
        data: { claims: { sub: claims.sub, user_metadata: {} } },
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
      // Relative: the browser stays on the host it came from. 303: followed with a GET even by a
      // WebKit that would resend a 307 with the sign-in's POST.
      expect(answer.headers.get("location")).toBe("/app");
      expect(answer.status).toBe(303);
    },
  );
});

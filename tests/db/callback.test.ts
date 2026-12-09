import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import pg from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inviteMember } from "@/server/modules/shops/members";
import seed from "../../prisma/seed.json";
import { authUser } from "./support/profiles";

// Only Supabase's exchange is stubbed: a person with a profile and a shop lands on this site.
const claims = vi.hoisted(() => ({
  sub: "",
  email: undefined as string | undefined,
  name: undefined as string | undefined,
  signOuts: [] as unknown[],
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      exchangeCodeForSession: async () => ({ error: null }),
      signOut: async (o: unknown) => {
        claims.signOuts.push(o);
        return { error: null };
      },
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
    await db.query("DELETE FROM auth.users WHERE id = ANY($1)", [people]);
    await db.end();
  });
  const signIn = async (next: string) => {
    const id = randomUUID();
    people.push(id);
    await authUser(id, `google+${id}@gmail.com`);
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

// docs/tenancy.md, "Accounts without a shop": Google makes an account on its own; ours keeps none it cannot use.
describe("a Google sign-in that finds no MechaBoard account", () => {
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  const made: string[] = [];
  afterAll(async () => {
    await db.query("DELETE FROM shop_invitations WHERE email = ANY($1)", [
      made.map((id) => `google+${id}@gmail.com`),
    ]);
    await db.query("DELETE FROM auth.users WHERE id = ANY($1)", [made]);
    await db.end();
  });
  // An account as Google's sign-in leaves it: the address only.
  async function googleAccount() {
    const id = randomUUID();
    made.push(id);
    const email = `google+${id}@gmail.com`;
    await db.query(
      "INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, $2, now())",
      [id, email],
    );
    Object.assign(claims, { sub: id, email, name: "Ñ Google Nadie" });
    claims.signOuts.length = 0;
    return { id, email };
  }
  const land = async (next = "/app") => {
    const { GET } = await import("@/app/auth/callback/route");
    return GET(
      new NextRequest(
        `http://127.0.0.1:3000/auth/callback?code=sample&next=${encodeURIComponent(next)}`,
      ),
    );
  };
  const left = async (id: string) =>
    (await db.query("SELECT 1 FROM auth.users WHERE id = $1", [id])).rowCount;

  it("deletes that account at once, signs the browser out, and says so on sign-in", async () => {
    const { id } = await googleAccount();
    const answer = await land();
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/entrar?error=sin-cuenta");
    expect(await left(id)).toBe(0);
    expect(claims.signOuts).toEqual([{ scope: "local" }]);
  });

  it("from a team's link for another address, keeps the way back to it, where the right address gets its code", async () => {
    const { id } = await googleAccount();
    const answer = await land("/invitacion/abc");
    expect(answer.headers.get("location")).toBe(
      "/entrar?error=sin-cuenta&next=%2Finvitacion%2Fabc",
    );
    expect(await left(id)).toBe(0);
  });

  // Back to the invitation's own page, which names the address it is for and sends its code there.
  it("from a shop invitation for another address, goes back to that invitation's page", async () => {
    await googleAccount();
    expect((await land("/registro/abc")).headers.get("location")).toBe(
      "/registro/abc?error=otro-correo",
    );
    await googleAccount();
    expect(
      (await land("/registro/abc?next=%2Fapp%2Fperfil")).headers.get(
        "location",
      ),
    ).toBe("/registro/abc?next=%2Fapp%2Fperfil&error=otro-correo");
    await googleAccount();
    expect((await land("/registro")).headers.get("location")).toBe(
      "/entrar?error=sin-cuenta&next=%2Fregistro",
    );
  });

  it("never keeps a way out of the site", async () => {
    await googleAccount();
    expect((await land("//evil.example")).headers.get("location")).toBe(
      "/entrar?error=sin-cuenta",
    );
  });

  it("keeps an account an invitation by email waits for", async () => {
    const { id, email } = await googleAccount();
    await db.query(
      `INSERT INTO shop_invitations (email, person_name, shop_name, token_hash, created_by)
       VALUES ($1, 'Ñ Invitada', 'Taller Ñ', md5(random()::text) || md5(random()::text), $2)`,
      [email, seed.profiles[0].id],
    );
    const answer = await land();
    expect(answer.headers.get("location")).not.toContain("sin-cuenta");
    expect(await left(id)).toBe(1);
    expect(claims.signOuts).toEqual([]);
  });
});

// Auth answered with an error instead of a code: its hook refused the account, or Google failed (docs/tenancy.md, "Sign-in codes").
describe("Auth's answer without a code", () => {
  const land = async (query: string) => {
    const { GET } = await import("@/app/auth/callback/route");
    const answer = await GET(
      new NextRequest(`http://127.0.0.1:3000/auth/callback?${query}`),
    );
    expect(answer.status).toBe(303);
    return answer.headers.get("location");
  };

  it("the hook's refusal (403, access_denied with a code) says no invitation was found, back to the link", async () => {
    expect(
      await land(
        "error=access_denied&error_code=unknown&error_description=Las+cuentas+se+crean+solo+por+invitaci%C3%B3n&next=%2Finvitacion%2Fabc",
      ),
    ).toBe("/entrar?error=sin-invitacion&next=%2Finvitacion%2Fabc");
    expect(
      await land("error=access_denied&error_code=&error_description=x"),
    ).toBe("/entrar?error=sin-invitacion");
    expect(
      await land(
        "error=access_denied&error_description=Las+cuentas+se+crean+solo+por+invitaci%C3%B3n%3A+entre+con+el+enlace+de+su+invitaci%C3%B3n.",
      ),
    ).toBe("/entrar?error=sin-invitacion");
  });

  it("the hook's refusal from a shop invitation's page goes back to that page, which says the invitation is for another email", async () => {
    expect(
      await land(
        "error=access_denied&error_code=unknown&next=%2Fregistro%2Fabc%3Fnext%3D%252Fapp",
      ),
    ).toBe("/registro/abc?next=%2Fapp&error=otro-correo");
    expect(
      await land("error=access_denied&error_code=unknown&next=%2Fregistro"),
    ).toBe("/entrar?error=sin-invitacion&next=%2Fregistro");
    expect(
      await land(
        "error=access_denied&error_code=unknown&next=%2Fregistro%2Fabc%2F..%2F..%2Fapp%2Fperfil",
      ),
    ).toBe("/entrar?error=sin-invitacion&next=%2Fapp%2Fperfil");
  });

  it("a cancel at Google, or any other failure, says Google failed and keeps the page the person was going to", async () => {
    expect(
      await land(
        "error=access_denied&error_description=The+user+denied+access&next=%2Fapp%2Fperfil",
      ),
    ).toBe("/entrar?error=google&next=%2Fapp%2Fperfil");
    expect(
      await land(
        "error=server_error&error_code=unexpected_failure&next=%2Finvitacion%2Fabc",
      ),
    ).toBe("/entrar?error=google&next=%2Finvitacion%2Fabc");
    expect(await land("next=%2Fapp")).toBe("/entrar?error=google");
    expect(await land("next=//evil.example")).toBe("/entrar?error=google");
    expect(await land("")).toBe("/entrar?error=google");
  });
});

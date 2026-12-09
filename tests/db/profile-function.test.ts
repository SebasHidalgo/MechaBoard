import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  account,
  admin,
  as,
  cleanUp,
  owner,
  shopInvitation,
} from "./support/contexts";
import { teamInvitation } from "./support/invitations";

// A profile only on the way to an invitation (docs/tenancy.md, "Who may make a profile" and "Contexts").

const make = (person: string, link: string | null, name = "Ñ Persona") =>
  as(
    "app_self",
    { person },
    "SELECT app.create_profile($1, $2, NULL) AS made",
    [link, name],
  );
const profile = async (id: string) =>
  (await owner.query("SELECT name, email FROM profiles WHERE id = $1", [id]))
    .rows[0];
const address = () => `persona-${randomUUID()}@prueba.cr`;
const forgotten: string[] = [];
const fresh = async (email: string, verified = true) => {
  const id = await account(email, { verified });
  forgotten.push(id);
  return id;
};

afterAll(async () => {
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [forgotten]);
  await cleanUp();
});

describe("app_self makes no profile by itself", () => {
  it("cannot insert one directly, even its own (F2-C's follow-up, docs/f2.md)", async () => {
    const me = await fresh(address());
    expect(
      await as(
        "app_self",
        { person: me },
        "INSERT INTO profiles (id, name) VALUES ($1, 'Ñ Sin Función')",
        [me],
      ),
    ).toBe("42501");
    expect(await profile(me)).toBeUndefined();
    const held = await owner.query(
      "SELECT has_any_column_privilege('app_self', 'public.profiles', 'INSERT') AS insert",
    );
    expect(held.rows[0].insert).toBe(false);
  });

  it("is refused with no invitation at all", async () => {
    expect(await make(await fresh(address()), null)).toBe("MB027");
  });

  it("needs a person", async () => {
    expect(await make("", null)).toBe("MB011");
  });
});

describe("a team link", () => {
  it("an open link without an address makes the profile, with the verified address", async () => {
    const email = address();
    const me = await fresh(email.toUpperCase());
    const { hash } = await teamInvitation(null);
    expect(await make(me, hash, "  Ñ Con Enlace  ")).toEqual([{ made: true }]);
    expect(await profile(me)).toEqual({ name: "Ñ Con Enlace", email });
  });

  it("a link for this address makes it; another address's does not", async () => {
    const email = address();
    const me = await fresh(email);
    expect(await make(me, (await teamInvitation(address())).hash)).toBe(
      "MB027",
    );
    expect(await make(me, (await teamInvitation(email)).hash)).toEqual([
      { made: true },
    ]);
  });

  it.each([
    ["revoked", { revoked: true }],
    ["expired", { expired: true }],
  ])("a %s link does not", async (_, opts) => {
    const me = await fresh(address());
    expect(await make(me, (await teamInvitation(null, opts)).hash)).toBe(
      "MB027",
    );
  });

  it("a used link does not", async () => {
    const me = await fresh(address());
    const { hash } = await teamInvitation(null);
    await owner.query(
      "UPDATE invitations SET accepted_at = now(), accepted_by = invited_by WHERE token_hash = $1",
      [hash],
    );
    expect(await make(me, hash)).toBe("MB027");
  });

  it("an unknown or malformed hash does not", async () => {
    const me = await fresh(address());
    expect(await make(me, "f".repeat(64))).toBe("MB027");
    expect(await make(me, "no es un hash")).toBe("MB027");
  });
});

describe("an invitation for the verified address, without its link", () => {
  it("a team invitation by email makes it", async () => {
    const email = address();
    const me = await fresh(email);
    await teamInvitation(email);
    expect(await make(me, null)).toEqual([{ made: true }]);
  });

  it("an unverified address does not", async () => {
    const email = address();
    const me = await fresh(email, false);
    await teamInvitation(email);
    expect(await make(me, null)).toBe("MB027");
  });

  it("an expired team invitation does not", async () => {
    const email = address();
    const me = await fresh(email);
    await teamInvitation(email, { expired: true });
    expect(await make(me, null)).toBe("MB027");
  });

  it("an open invitation to open a shop makes it; a revoked one does not", async () => {
    const operator = await admin();
    const email = address();
    const me = await fresh(email);
    const revoked = await shopInvitation(operator, email);
    await owner.query(
      "UPDATE shop_invitations SET revoked_at = now(), revoked_by = created_by WHERE id = $1",
      [revoked.id],
    );
    expect(await make(me, null)).toBe("MB027");
    await shopInvitation(operator, email);
    expect(await make(me, null)).toEqual([{ made: true }]);
  });
});

describe("never twice, never over another", () => {
  it("an existing profile stays as it is", async () => {
    const email = address();
    const me = await fresh(email);
    const { hash } = await teamInvitation(null);
    await make(me, hash, "Ñ Primera");
    expect(await make(me, hash, "Ñ Segunda")).toEqual([{ made: false }]);
    expect((await profile(me)).name).toBe("Ñ Primera");
  });

  it("a name the table refuses is refused", async () => {
    const me = await fresh(address());
    const { hash } = await teamInvitation(null);
    expect(await make(me, hash, "   ")).toBe("23514");
  });
});

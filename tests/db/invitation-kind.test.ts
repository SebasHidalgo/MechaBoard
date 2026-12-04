import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { account, admin, as, cleanUp, hash, owner } from "./support/contexts";

// A shop invitation is for a new person (with their name) or an existing account (docs/tenancy.md, "Shop invitations").
afterAll(cleanUp);

const mail = () => `clase-${randomUUID()}@prueba.cr`;
const TWO = "aal2";
const invite = async (
  email: string,
  kind: string | null,
  personName: string | null,
) =>
  as(
    "app_operator",
    { person: await admin(), aal: TWO },
    kind
      ? `INSERT INTO shop_invitations (email, kind, person_name, shop_name, token_hash)
         VALUES ($1, $2::shop_invitation_kind, $3, 'Taller Ñandú', $4) RETURNING kind, person_name`
      : `INSERT INTO shop_invitations (email, person_name, shop_name, token_hash)
         VALUES ($1, $2, 'Taller Ñandú', $3) RETURNING kind, person_name`,
    kind
      ? [email, kind, personName, hash(randomUUID())]
      : [email, personName, hash(randomUUID())],
  );

describe("an invitation's kind", () => {
  it("an existing account's: the address has an account with a profile, and no name is asked", async () => {
    const email = mail();
    await account(email, { name: "Dueña Ñ" });
    expect(await invite(email, "existing_account", null)).toEqual([
      { kind: "existing_account", person_name: null },
    ]);
  });

  it("an existing account's needs that account and its profile (MB024)", async () => {
    expect(await invite(mail(), "existing_account", null)).toBe("MB024");
    const bare = mail();
    await account(bare);
    expect(await invite(bare, "existing_account", null)).toBe("MB024");
  });

  it("a new person's needs their name, and an address with no profile yet", async () => {
    expect(await invite(mail(), "new_person", null)).toBe("23514");
    const taken = mail();
    await account(taken, { name: "Ya tiene cuenta" });
    expect(await invite(taken, "new_person", "Otra Persona")).toBe("MB024");
    const bare = mail();
    await account(bare);
    expect(await invite(bare, "new_person", "Marta Ñúñez")).toEqual([
      { kind: "new_person", person_name: "Marta Ñúñez" },
    ]);
  });

  it("an existing account's never carries a name", async () => {
    const email = mail();
    await account(email, { name: "Dueña Ñ" });
    expect(await invite(email, "existing_account", "Dueña Ñ")).toBe("23514");
  });

  it("is a new person's when the write names none, as production's code before F1-L writes it", async () => {
    expect(await invite(mail(), null, "Marta Ñúñez")).toEqual([
      { kind: "new_person", person_name: "Marta Ñúñez" },
    ]);
  });

  it("holds for every writer, the database's owner too", async () => {
    const r = await owner
      .query(
        `INSERT INTO shop_invitations (email, kind, shop_name, token_hash, created_by)
         VALUES ($1, 'existing_account', 'Taller Ñ', $2, $3)`,
        [mail(), hash(randomUUID()), await admin()],
      )
      .then(
        () => "ok",
        (e: { code?: string }) => e.code,
      );
    expect(r).toBe("MB024");
  });
});

describe("app.admin_address_kind", () => {
  it("tells an admin with two factors what an address is: an account with a profile, a new person, or an admin", async () => {
    const me = await admin();
    const email = mail();
    await account(email, { name: "Dueña Ñ" });
    const bare = mail();
    await account(bare);
    const other = await admin();
    const { rows } = await owner.query<{ email: string }>(
      "SELECT email FROM auth.users WHERE id = $1",
      [other],
    );
    const ask = (address: string, aal: string) =>
      as(
        "app_operator",
        { person: me, aal },
        "SELECT app.admin_address_kind($1) AS kind",
        [address],
      );
    expect(await ask(` ${email.toUpperCase()}`, TWO)).toEqual([
      { kind: "existing_account" },
    ]);
    expect(await ask(bare, TWO)).toEqual([{ kind: "new_person" }]);
    expect(await ask(mail(), TWO)).toEqual([{ kind: "new_person" }]);
    expect(await ask(rows[0].email, TWO)).toEqual([{ kind: "admin" }]);
    expect(await ask(email, "aal1")).toEqual([{ kind: null }]);
  });

  it.each(["app_user", "app_self", "app_guest", "app_pilot", "app_job"])(
    "%s cannot ask",
    async (role) => {
      expect(
        await as(
          role,
          { person: randomUUID() },
          "SELECT app.admin_address_kind($1)",
          [mail()],
        ),
      ).toBe("42501");
    },
  );
});

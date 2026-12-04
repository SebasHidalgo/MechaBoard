import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { signInAllowed, teamLinkAllows } from "@/server/db/guest";
import {
  account,
  admin,
  as,
  cleanUp,
  hash,
  owner,
  shopInvitation,
} from "./support/contexts";
import { shopWithOwner } from "../support/shops";

// A code only for a known address: an account with a profile, or an open invitation by email (docs/tenancy.md, "Sign-in codes").
afterAll(cleanUp);

const mail = () => `entrada-${randomUUID()}@prueba.cr`;
const DAY = 86_400_000;
const allowed = async (address: string) =>
  as("app_guest", {}, "SELECT app.sign_in_allowed($1) AS ok", [address]);

async function teamInvitation(
  email: string | null,
  opts: { expired?: boolean; revoked?: boolean; token?: string } = {},
) {
  const host = await account(mail(), { name: "Dueña Ñ" });
  const shop = await shopWithOwner(host, {
    name: "Taller Equipo Ñ",
    canton: "103",
    phone: "2222-3333",
  });
  const created = new Date(Date.now() - (opts.expired ? 10 : 0) * DAY);
  await owner.query(
    `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by, created_at, expires_at, revoked_at, revoked_by)
     VALUES ($1, 'mechanic', $2, $3, $4, $5, $6, $7, $8)`,
    [
      shop.id,
      email,
      hash(opts.token ?? randomUUID()),
      host,
      created,
      new Date(created.getTime() + 7 * DAY),
      opts.revoked ? new Date() : null,
      opts.revoked ? host : null,
    ],
  );
}

describe("app.sign_in_allowed", () => {
  it("says yes for an account with a profile, however the address is typed", async () => {
    const email = mail();
    await account(email, { name: "Marta Ñúñez" });
    expect(await allowed(email)).toEqual([{ ok: true }]);
    expect(await allowed(`  ${email.toUpperCase()} `)).toEqual([{ ok: true }]);
  });

  it("says yes for an open invitation to open a shop, or to join a team, by email", async () => {
    const shopEmail = mail();
    await shopInvitation(await admin(), shopEmail);
    expect(await allowed(shopEmail)).toEqual([{ ok: true }]);
    const teamEmail = mail();
    await teamInvitation(teamEmail);
    expect(await allowed(teamEmail)).toEqual([{ ok: true }]);
  });

  it("says no for an unknown address, an account with only its address, or invitations no longer open", async () => {
    expect(await allowed(mail())).toEqual([{ ok: false }]);
    const bare = mail();
    await account(bare);
    expect(await allowed(bare)).toEqual([{ ok: false }]);
    const lapsed = mail();
    await shopInvitation(await admin(), lapsed, {
      createdAt: new Date(Date.now() - 20 * DAY),
      expiresAt: new Date(Date.now() - DAY),
    });
    expect(await allowed(lapsed)).toEqual([{ ok: false }]);
    const expiredTeam = mail();
    await teamInvitation(expiredTeam, { expired: true });
    expect(await allowed(expiredTeam)).toEqual([{ ok: false }]);
    const revokedTeam = mail();
    await teamInvitation(revokedTeam, { revoked: true });
    expect(await allowed(revokedTeam)).toEqual([{ ok: false }]);
  });

  it("answers yes or no and nothing else", async () => {
    const rows = (await as(
      "app_guest",
      {},
      "SELECT * FROM app.sign_in_allowed($1)",
      [mail()],
    )) as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    expect(Object.values(rows[0])).toEqual([false]);
  });

  it.each([
    "app_user",
    "app_self",
    "app_operator",
    "app_pilot",
    "app_form",
    "app_job",
  ])("%s cannot ask", async (role) => {
    expect(
      await as(
        role,
        { person: randomUUID() },
        "SELECT app.sign_in_allowed($1)",
        [mail()],
      ),
    ).toBe("42501");
  });

  it("app_guest still reads no account and no profile", async () => {
    expect(await as("app_guest", {}, "SELECT 1 FROM profiles")).toBe("42501");
    expect(await as("app_guest", {}, "SELECT 1 FROM auth.users")).toBe("42501");
  });
});

// A team link's sign-in may make an account: only while the link is open, and for its own address if it names one.
describe("app.team_link_allows", () => {
  const allows = (token: string, address: string) =>
    as("app_guest", {}, "SELECT app.team_link_allows($1, $2) AS ok", [
      hash(token),
      address,
    ]);

  it("an open link that names no address: any address", async () => {
    const token = randomUUID();
    await teamInvitation(null, { token });
    expect(await allows(token, mail())).toEqual([{ ok: true }]);
  });

  it("an open link by email: only that address, however typed", async () => {
    const token = randomUUID();
    const email = mail();
    await teamInvitation(email, { token });
    expect(await allows(token, ` ${email.toUpperCase()}`)).toEqual([
      { ok: true },
    ]);
    expect(await allows(token, mail())).toEqual([{ ok: false }]);
  });

  it("a revoked, expired or unknown link: none", async () => {
    const revoked = randomUUID();
    await teamInvitation(null, { token: revoked, revoked: true });
    const expired = randomUUID();
    await teamInvitation(null, { token: expired, expired: true });
    for (const token of [revoked, expired, randomUUID()])
      expect(await allows(token, mail())).toEqual([{ ok: false }]);
  });

  it.each(["app_user", "app_self", "app_operator", "app_pilot", "app_job"])(
    "%s cannot ask",
    async (role) => {
      expect(
        await as(
          role,
          { person: randomUUID() },
          "SELECT app.team_link_allows($1, $2)",
          [hash(randomUUID()), mail()],
        ),
      ).toBe("42501");
    },
  );
});

describe("the server's own questions, as app_guest", () => {
  it("signInAllowed: yes for an account with a profile, no for an unknown address", async () => {
    const email = mail();
    await account(email, { name: "Marta Ñúñez" });
    expect(await signInAllowed(email)).toBe(true);
    expect(await signInAllowed(mail())).toBe(false);
  });

  it("teamLinkAllows: by the link's hash", async () => {
    const token = randomUUID();
    await teamInvitation(null, { token });
    expect(await teamLinkAllows(hash(token), mail())).toBe(true);
    expect(await teamLinkAllows(hash(randomUUID()), mail())).toBe(false);
  });
});

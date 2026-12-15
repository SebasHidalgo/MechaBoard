import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { deleteAbandonedAccounts } from "@/server/modules/people/retention";
import { deleteEmptyAccounts } from "@/server/modules/registration/retention";
import { account, admin, as, cleanUp, owner } from "./support/contexts";
import { shopWithOwner } from "../support/shops";

// An account is its Auth user and its profile together (docs/tenancy.md, "Accounts").
afterAll(cleanUp);

const DAY = 86_400_000;
const superuser = new URL(
  process.env.TEST_ADMIN_URL ??
    "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
);
superuser.pathname = new URL(process.env.DIRECT_URL!).pathname;

const mail = () => `cuenta-${randomUUID()}@prueba.cr`;
const ago = (days: number) => new Date(Date.now() - days * DAY);

// One transaction as a role only a superuser may switch to: Auth's own, or Supabase's API roles.
async function asRole(role: string, sql: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: superuser.toString() });
  await c.connect();
  try {
    await c.query("BEGIN");
    await c.query(`SET LOCAL ROLE ${role}`);
    const { rows } = await c.query(sql, params);
    await c.query("COMMIT");
    return rows;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    return (e as { code?: string }).code ?? String(e);
  } finally {
    await c.end();
  }
}

// As the database's owner, as the SQL editor runs it: the rows, or the refusal's code and message.
async function asOwner(sql: string, params: unknown[] = []) {
  try {
    return (await owner.query(sql, params)).rows;
  } catch (e) {
    const { code, message } = e as { code: string; message: string };
    return { code, message };
  }
}

async function shopOf(boss: string, name = `Taller Ñ ${randomUUID()}`) {
  return (
    await shopWithOwner(boss, { name, canton: "103", phone: "2222-3333" })
  ).id;
}
const join = (shop: string, person: string, role = "mechanic") =>
  owner.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
    [shop, person, role],
  );

// What Auth keeps of an account: identities, sessions, factors (they cascade), its log and its OAuth flows (they do not).
async function authRows(id: string, email: string) {
  for (const t of ["auth.identities", "auth.sessions", "auth.mfa_factors"])
    await owner.query(`INSERT INTO ${t} (user_id) VALUES ($1)`, [id]);
  await owner.query(
    `INSERT INTO auth.audit_log_entries (payload, created_at)
     VALUES ($1::json, now()), ($2::json, now())`,
    [
      JSON.stringify({ actor_id: id, actor_username: email, action: "login" }),
      JSON.stringify({
        actor_id: randomUUID(),
        action: "user_deleted",
        traits: { user_id: id, user_email: email },
      }),
    ],
  );
  await owner.query("INSERT INTO auth.flow_state (user_id) VALUES ($1)", [id]);
}

// How many rows of each kind the account still has anywhere.
async function left(id: string, email: string) {
  const { rows } = await owner.query(
    `SELECT (SELECT count(*) FROM auth.users WHERE id = $1)::int AS users,
            (SELECT count(*) FROM auth.identities WHERE user_id = $1)::int AS identities,
            (SELECT count(*) FROM auth.sessions WHERE user_id = $1)::int AS sessions,
            (SELECT count(*) FROM auth.mfa_factors WHERE user_id = $1)::int AS factors,
            (SELECT count(*) FROM auth.audit_log_entries
             WHERE payload->>'actor_id' = $1::text OR payload#>>'{traits,user_id}' = $1::text
                OR payload->>'actor_username' = $2)::int AS log,
            (SELECT count(*) FROM auth.flow_state WHERE user_id = $1)::int AS flows,
            (SELECT count(*) FROM profiles WHERE id = $1)::int AS profiles,
            (SELECT count(*) FROM memberships WHERE profile_id = $1)::int AS memberships,
            (SELECT count(*) FROM platform_admins WHERE profile_id = $1)::int AS admins`,
    [id, email],
  );
  return rows[0];
}
const NOTHING = {
  users: 0,
  identities: 0,
  sessions: 0,
  factors: 0,
  log: 0,
  flows: 0,
  profiles: 0,
  memberships: 0,
  admins: 0,
};
const removals = async (person: string) =>
  (
    await owner.query(
      "SELECT shop_id, actor_id, from_role FROM membership_events WHERE subject_id = $1 AND action = 'member.removed' ORDER BY seq",
      [person],
    )
  ).rows;

describe("neither half without the other", () => {
  it("a profile cannot exist without its Auth user", async () => {
    expect(
      await asOwner("INSERT INTO profiles (id, name) VALUES ($1, 'Ñ Suelta')", [
        randomUUID(),
      ]),
    ).toMatchObject({ code: "23503" });
  });

  it("the link between the halves is no role's but the owner's", async () => {
    const person = await account(mail(), { name: "Ñ Enlazada" });
    for (const role of ["app_user", "app_self", "app_job", "app_operator"])
      expect(
        await as(role, { person }, "DELETE FROM app.accounts WHERE id = $1", [
          person,
        ]),
      ).toBe("42501");
    for (const role of ["anon", "authenticated", "supabase_auth_admin"])
      expect(await asRole(role, "SELECT id FROM app.accounts")).toBe("42501");
  });

  it("deleting the Auth user, as Auth does, deletes the profile, its memberships and Auth's log of it", async () => {
    const email = mail();
    const person = await account(email, { name: "Ñ Mecánica" });
    const shop = await shopOf(await account(mail(), { name: "Ñ Dueña" }));
    await join(shop, person);
    await authRows(person, email);
    expect(
      await asRole(
        "supabase_auth_admin",
        "DELETE FROM auth.users WHERE id = $1",
        [person],
      ),
    ).toEqual([]);
    expect(await left(person, email)).toEqual(NOTHING);
    expect(await removals(person)).toEqual([
      { shop_id: shop, actor_id: null, from_role: "mechanic" },
    ]);
  });

  it("deleting the Auth user of a shop's only owner is refused, and nothing goes", async () => {
    const email = mail();
    const boss = await account(email, { name: "Ñ Única" });
    await shopOf(boss);
    await authRows(boss, email);
    expect(
      await asRole(
        "supabase_auth_admin",
        "DELETE FROM auth.users WHERE id = $1",
        [boss],
      ),
    ).toBe("MB001");
    expect(await left(boss, email)).toMatchObject({
      users: 1,
      identities: 1,
      log: 2,
      profiles: 1,
      memberships: 1,
    });
  });

  it("deleting the profile deletes its Auth user and everything Auth keeps of it", async () => {
    const email = mail();
    const person = await account(email, { name: "Ñ Recepción" });
    await join(
      await shopOf(await account(mail(), { name: "Ñ Jefa" })),
      person,
      "reception",
    );
    await authRows(person, email);
    expect(
      await asOwner("DELETE FROM profiles WHERE id = $1", [person]),
    ).toEqual([]);
    expect(await left(person, email)).toEqual(NOTHING);
  });

  it("deleting the profile of a shop's only owner is refused; with a second owner it goes", async () => {
    const email = mail();
    const boss = await account(email, { name: "Ñ Sola" });
    const shop = await shopOf(boss);
    expect(
      await asOwner("DELETE FROM profiles WHERE id = $1", [boss]),
    ).toMatchObject({ code: "MB001" });
    expect(await left(boss, email)).toMatchObject({ users: 1, profiles: 1 });
    await join(shop, await account(mail(), { name: "Ñ Socia" }), "owner");
    expect(await asOwner("DELETE FROM profiles WHERE id = $1", [boss])).toEqual(
      [],
    );
    expect(await left(boss, email)).toEqual(NOTHING);
  });
});

const deleteAccount = (address: string) =>
  asOwner("SELECT app.delete_account($1) AS done", [address]);

describe("app.delete_account(address), from the SQL editor", () => {
  it("deletes the account and everything of it, found by its address in any case", async () => {
    const email = mail();
    const person = await account(email, { name: "Ñ Doble" });
    const first = await shopOf(await account(mail(), { name: "Ñ Uno" }));
    const second = await shopOf(await account(mail(), { name: "Ñ Dos" }));
    await join(first, person);
    await join(second, person, "owner");
    await authRows(person, email);
    expect(await deleteAccount(`  ${email.toUpperCase()} `)).toEqual([
      { done: expect.stringMatching(/2 memberships/) },
    ]);
    expect(await left(person, email)).toEqual(NOTHING);
    // In whichever order the rows are deleted.
    const removed = await removals(person);
    expect(removed).toHaveLength(2);
    expect(removed).toEqual(
      expect.arrayContaining([
        { shop_id: first, actor_id: null, from_role: "mechanic" },
        { shop_id: second, actor_id: null, from_role: "owner" },
      ]),
    );
  });

  it("deletes an admin's listing with the account", async () => {
    const email = mail();
    const listed = await admin(email);
    expect(await deleteAccount(email)).toEqual([{ done: expect.any(String) }]);
    expect(await left(listed, email)).toEqual(NOTHING);
  });

  it("refuses a shop's only owner, naming the shop, and deletes nothing", async () => {
    const email = mail();
    const boss = await account(email, { name: "Ñ Dueña Sola" });
    const name = `Taller Ñandú ${randomUUID()}`;
    await shopOf(boss, name);
    const refused = await deleteAccount(email);
    expect(refused).toMatchObject({ code: "MB001" });
    expect((refused as { message: string }).message).toContain(name);
    expect(await left(boss, email)).toMatchObject({
      users: 1,
      profiles: 1,
      memberships: 1,
    });
  });

  it("deletes an account that has only its address, with Auth's log of it", async () => {
    const email = mail();
    const bare = await account(email);
    await authRows(bare, email);
    expect(await deleteAccount(email)).toEqual([{ done: expect.any(String) }]);
    expect(await left(bare, email)).toEqual(NOTHING);
  });

  it("refuses an address no account has, or two accounts share", async () => {
    expect(await deleteAccount(mail())).toMatchObject({ code: "P0002" });
    const email = mail();
    const one = await account(email, { name: "Ñ Una" });
    const other = await account(mail(), { name: "Ñ Otra" });
    await owner.query("UPDATE profiles SET email = $2 WHERE id = $1", [
      other,
      email,
    ]);
    expect(await deleteAccount(email)).toMatchObject({ code: "P0003" });
    for (const id of [one, other])
      expect(await left(id, email)).toMatchObject({ users: 1, profiles: 1 });
  });

  it("no role the app or Supabase's API runs as may run it", async () => {
    const email = mail();
    const kept = await account(email, { name: "Ñ Intacta" });
    const call = "SELECT app.delete_account($1)";
    for (const role of [
      "app_user",
      "app_self",
      "app_pilot",
      "app_form",
      "app_catalog",
      "app_job",
      "app_guest",
      "app_operator",
      "mechaboard_runtime",
    ])
      expect(await as(role, { person: kept }, call, [email])).toBe("42501");
    for (const role of ["anon", "authenticated", "app_onboarding"])
      expect(await asRole(role, call, [email])).toBe("42501");
    expect(await left(kept, email)).toMatchObject({ users: 1, profiles: 1 });
  });
});

// The read-only query docs/deploy.md §5.6 gives Guillermo for the hosted project.
const ORPHANS =
  /```sql\n\s*(-- Cuentas con una sola mitad[\s\S]*?)\n\s*```/.exec(
    readFileSync("docs/deploy.md", "utf8"),
  )?.[1];

describe("the daily cleanup and the orphan query", () => {
  it("the cleanup deletes both halves of what it deletes", async () => {
    const named = mail();
    const abandoned = await account(named, {
      name: "Ñ Abandonada",
      createdAt: ago(100),
    });
    await authRows(abandoned, named);
    const bareEmail = mail();
    const bare = await account(bareEmail, {
      createdAt: ago(60),
      lastSignInAt: ago(31),
    });
    await authRows(bare, bareEmail);
    await deleteAbandonedAccounts();
    await deleteEmptyAccounts();
    expect(await left(abandoned, named)).toEqual(NOTHING);
    expect(await left(bare, bareEmail)).toEqual(NOTHING);
  });

  it("the query is read-only and lists each half alone, with its state", async () => {
    expect(ORPHANS).toBeDefined();
    const recent = await account(mail(), { createdAt: ago(2) });
    const stale = await account(mail(), { createdAt: ago(45) });
    const c = new pg.Client({ connectionString: process.env.DIRECT_URL });
    await c.connect();
    try {
      await c.query("BEGIN READ ONLY");
      const { rows } = await c.query(ORPHANS!);
      await c.query("COMMIT");
      const of = (id: string) => rows.find((r) => r.id === id);
      expect(of(recent)).toMatchObject({
        half: "Auth user without profile",
        state: "recent: signed in within 30 days",
      });
      expect(of(stale)).toMatchObject({
        half: "Auth user without profile",
        state: "orphan",
      });
      // A profile left alone, as before its link: made in a transaction that never commits.
      await c.query("BEGIN");
      await c.query("ALTER TABLE profiles DISABLE TRIGGER profiles_link");
      const lone = randomUUID();
      const boss = await shopOfIn(c, lone);
      const r = await c.query(ORPHANS!);
      expect(r.rows.find((x) => x.id === lone)).toMatchObject({
        half: "profile without Auth user",
        state: "orphan",
        only_owner_of: boss,
      });
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      await c.end();
    }
  });
});

// A profile with no Auth user owning a shop, inside the caller's open transaction; the shop as the query names it.
async function shopOfIn(c: pg.Client, person: string) {
  const name = `Taller Huérfano ${randomUUID()}`;
  await c.query("INSERT INTO profiles (id, name) VALUES ($1, 'Ñ Huérfana')", [
    person,
  ]);
  const { rows } = await c.query(
    "INSERT INTO shops (name, canton, phone) VALUES ($1, '103', '2222-3333') RETURNING id",
    [name],
  );
  await c.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'owner')",
    [rows[0].id, person],
  );
  return `${name} (${rows[0].id})`;
}

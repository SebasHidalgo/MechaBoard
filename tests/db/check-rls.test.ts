import { execFileSync } from "node:child_process";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { findProblems } from "../../tools/db/rls-rules.mjs";
import { rollback } from "./support/rollback";

// db:check-rls ends every deploy; each bad state is made in a transaction that is rolled back.
const pool = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// A few states need the test server's superuser: a superuser app_user, an owner losing BYPASSRLS.
const adminUrl = new URL(
  process.env.TEST_ADMIN_URL ??
    "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
);
adminUrl.pathname = new URL(process.env.DIRECT_URL!).pathname;
const database = adminUrl.pathname.slice(1);
const admin = new pg.Pool({ connectionString: adminUrl.toString() });
afterAll(() => Promise.all([pool.end(), admin.end()]));

async function problemsAfter(...statements: string[]) {
  return problemsAs(pool, statements);
}
async function problemsAs(on: pg.Pool, statements: string[]) {
  const c = await on.connect();
  try {
    await c.query("BEGIN");
    for (const s of statements) await c.query(s);
    return await findProblems(c);
  } finally {
    await rollback(c);
  }
}

const probe = "public.zz_check_rls_probe";

describe("db:check-rls", () => {
  it("passes on the migrated database", async () => {
    expect(await problemsAfter()).toEqual([]);
  });

  it.each([
    [
      "app_user is missing",
      "ALTER ROLE app_user RENAME TO zz_app_user_gone",
      /app_user is missing/,
    ],
    ["app_user can log in", "ALTER ROLE app_user LOGIN", /app_user can log in/],
    [
      "app_user bypasses RLS",
      "ALTER ROLE app_user BYPASSRLS",
      /app_user bypasses RLS/,
    ],
    [
      "app_user can create roles",
      "ALTER ROLE app_user CREATEROLE",
      /app_user can create roles/,
    ],
    [
      "app_user can create databases",
      "ALTER ROLE app_user CREATEDB",
      /app_user can create databases/,
    ],
  ])("fails when %s", async (_, statement, problem) => {
    expect(await problemsAfter(statement)).toContainEqual(
      expect.stringMatching(problem),
    );
  });

  it.each([
    [
      "supabase_auth_admin can run another function of ours",
      "GRANT EXECUTE ON FUNCTION app.sign_in_allowed(text) TO supabase_auth_admin",
      /supabase_auth_admin can run app\.sign_in_allowed\(address text\); only app\.before_user_created/,
    ],
    [
      "supabase_auth_admin cannot run the hook",
      "REVOKE EXECUTE ON FUNCTION app.before_user_created(jsonb) FROM supabase_auth_admin",
      /supabase_auth_admin cannot run app\.before_user_created\(event jsonb\): Auth would refuse every sign-up/,
    ],
    [
      "supabase_auth_admin holds a table of ours",
      "GRANT SELECT ON signup_allowances TO supabase_auth_admin",
      /supabase_auth_admin holds a privilege on table signup_allowances/,
    ],
    [
      "supabase_auth_admin can create in schema app",
      "GRANT CREATE ON SCHEMA app TO supabase_auth_admin",
      /supabase_auth_admin can create in schema app/,
    ],
  ])("fails when %s (Auth's hook)", async (_, statement, problem) => {
    expect(await problemsAfter(statement)).toContainEqual(
      expect.stringMatching(problem),
    );
  });

  // As the superuser: handing a table to app_user takes switching to it, which the owner no longer may.
  it("fails when app_user owns a table", async () => {
    expect(
      await problemsAs(admin, [
        `CREATE TABLE ${probe} (id int)`,
        "GRANT CREATE ON SCHEMA public TO app_user",
        `ALTER TABLE ${probe} OWNER TO app_user`,
      ]),
    ).toContainEqual(
      expect.stringMatching(/app_user owns .*zz_check_rls_probe/),
    );
  });

  describe("a table with a shop_id column", () => {
    const shopTable = `CREATE TABLE ${probe} (shop_id uuid)`;
    const enable = `ALTER TABLE ${probe} ENABLE ROW LEVEL SECURITY`;
    const force = `ALTER TABLE ${probe} FORCE ROW LEVEL SECURITY`;
    const policy = `CREATE POLICY zz_probe ON ${probe} FOR ALL TO app_user USING (shop_id = (SELECT app.shop_id()))`;
    const about = (problems: string[]) =>
      problems.filter((p) => p.includes("zz_check_rls_probe"));

    it("fails with RLS off", async () => {
      expect(about(await problemsAfter(shopTable))).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/RLS is off/),
          expect.stringMatching(/not forced/),
          expect.stringMatching(/no policy for app_user/),
        ]),
      );
    });

    it("fails with RLS on but not forced", async () => {
      expect(about(await problemsAfter(shopTable, enable, policy))).toEqual([
        expect.stringMatching(/not forced/),
      ]);
    });

    it("fails with no policy for app_user", async () => {
      expect(about(await problemsAfter(shopTable, enable, force))).toEqual([
        expect.stringMatching(/no policy for app_user/),
      ]);
    });

    it("passes once it is enabled, forced and has its policy", async () => {
      expect(
        about(await problemsAfter(shopTable, enable, force, policy)),
      ).toEqual([]);
    });
  });

  it.each([
    [
      "app_user is a superuser",
      ["ALTER ROLE app_user SUPERUSER"],
      /app_user is a superuser/,
      true,
    ],
    [
      "anon holds a privilege in public",
      ["GRANT SELECT ON public.shops TO anon"],
      /anon holds a privilege on table shops/,
      false,
    ],
    [
      "a guard trigger is disabled",
      ["ALTER TABLE public.shops DISABLE TRIGGER shops_guard"],
      /Trigger shops\.shops_guard is missing or disabled/,
      false,
    ],
    [
      "an Auth user's link no longer takes its profile",
      ["ALTER TABLE app.accounts DISABLE TRIGGER accounts_profile"],
      /Trigger app\.accounts\.accounts_profile is missing or disabled/,
      false,
    ],
    [
      "a role of the app holds the accounts' links",
      ["GRANT DELETE ON app.accounts TO app_self"],
      /app_self holds a privilege on table app\.accounts/,
      false,
    ],
    [
      "app_user can write the trail",
      ["GRANT INSERT ON public.membership_events TO app_user"],
      /app_user can write membership_events/,
      false,
    ],
    [
      "app_user can write the owners' history",
      ["GRANT UPDATE ON public.vehicle_owners TO app_user"],
      /app_user can write vehicle_owners/,
      false,
    ],
    [
      "app_user can write the catalog",
      ["GRANT INSERT ON public.vehicle_models TO app_user"],
      /app_user can write vehicle_models/,
      false,
    ],
    [
      "app_user can reach the collected «Otra» entries",
      ["GRANT DELETE ON public.vehicle_catalog_misses TO app_user"],
      /app_user can write vehicle_catalog_misses/,
      false,
    ],
    [
      "app_operator can write the admin's log",
      ["GRANT INSERT ON public.admin_events TO app_operator"],
      /app_operator can write admin_events; only the triggers may/,
      false,
    ],
    [
      "app_self can add a platform admin, through one column",
      ["GRANT INSERT (profile_id) ON public.platform_admins TO app_self"],
      /app_self can write platform_admins; only Supabase's SQL editor may/,
      false,
    ],
    [
      "app_guest can run an admin's function",
      ["GRANT EXECUTE ON FUNCTION app.admin_shops() TO app_guest"],
      /app_guest can run app\.admin_shops\(\), a SECURITY DEFINER function off its list/,
      false,
    ],
    [
      "a customer's edit no longer signals the screens",
      ["ALTER TABLE public.customers DISABLE TRIGGER live_signal"],
      /Trigger customers\.live_signal is missing or disabled/,
      false,
    ],
    [
      "a signed-in browser can run another function of ours",
      ["GRANT EXECUTE ON FUNCTION app.is_member() TO authenticated"],
      /authenticated can run app\.is_member\(\); only what API_FUNCTIONS/,
      false,
    ],
    [
      "anon can run the live check",
      ["GRANT EXECUTE ON FUNCTION app.live_allowed(text, text) TO anon"],
      /anon can run app\.live_allowed\(topic text, extension text\); only/,
      false,
    ],
    [
      "anon can run the staff's check on the photos' files",
      ["GRANT EXECUTE ON FUNCTION app.photo_file_allowed(text, text) TO anon"],
      /anon can run app\.photo_file_allowed\(name text, op text\); only/,
      false,
    ],
    [
      "Realtime's messages have a policy that is not ours",
      [
        "CREATE POLICY zz_probe ON realtime.messages FOR SELECT TO authenticated USING (true)",
      ],
      /realtime\.messages: policy zz_probe is not ours/,
      false,
    ],
    [
      "Realtime's messages lost the policy that lets a shop's people hear it",
      ["DROP POLICY live_hear ON realtime.messages"],
      /realtime\.messages: policy live_hear is missing/,
      false,
    ],
    [
      "the guard of shop invitations is disabled",
      [
        "ALTER TABLE public.shop_invitations DISABLE TRIGGER shop_invitations_guard",
      ],
      /Trigger shop_invitations\.shop_invitations_guard is missing or disabled/,
      false,
    ],
    [
      "a SECURITY DEFINER function in public does not pin its search_path",
      [
        "CREATE FUNCTION public.zz_probe() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$",
      ],
      /public\.zz_probe\(\) does not pin its search_path/,
      false,
    ],
    // With RLS forced, the app's owner connection reads a shop's tables only by bypassing RLS.
    [
      "a shop table's owner does not bypass RLS",
      ["ALTER ROLE postgres_supabase NOBYPASSRLS"],
      /memberships: its owner postgres_supabase does not bypass RLS/,
      true,
    ],
  ] as const)("fails when %s", async (_, statements, problem, superuser) => {
    expect(
      await problemsAs(superuser ? admin : pool, [...statements]),
    ).toContainEqual(expect.stringMatching(problem));
  });

  // Nothing past RLS: no role to inherit, no TRUNCATE or TRIGGER, nothing to replace in schema app.
  it.each([
    [
      "app_user is a member of another role",
      [
        "CREATE ROLE zz_check_rls_role NOLOGIN",
        "GRANT zz_check_rls_role TO app_user",
      ],
      /app_user is a member of zz_check_rls_role/,
      false,
    ],
    [
      "app_user can truncate a table",
      ["GRANT TRUNCATE ON public.shops TO app_user"],
      /app_user can truncate or add triggers to shops/,
      false,
    ],
    [
      "app_user can add triggers to a table",
      ["GRANT TRIGGER ON public.invitations TO app_user"],
      /app_user can truncate or add triggers to invitations/,
      false,
    ],
    [
      "app_user can create in schema app",
      ["GRANT CREATE ON SCHEMA app TO app_user"],
      /app_user can create in schema app/,
      false,
    ],
    [
      "app_user owns schema app",
      ["ALTER SCHEMA app OWNER TO app_user"],
      /app_user owns schema app/,
      true,
    ],
    // An owner may drop a guard's function, and its trigger with it (CASCADE).
    [
      "app_user owns a function",
      ["ALTER FUNCTION app.invitations_guard() OWNER TO app_user"],
      /app_user owns function app\.invitations_guard\(\)/,
      true,
    ],
  ] as const)("fails when %s", async (_, statements, problem, superuser) => {
    expect(
      await problemsAs(superuser ? admin : pool, [...statements]),
    ).toContainEqual(expect.stringMatching(problem));
  });

  // The app logs in as mechaboard_runtime (its rules: docs/tenancy.md).
  it.each([
    [
      "mechaboard_runtime is missing",
      ["ALTER ROLE mechaboard_runtime RENAME TO zz_runtime_gone"],
      /mechaboard_runtime is missing/,
      false,
    ],
    [
      "mechaboard_runtime bypasses RLS",
      ["ALTER ROLE mechaboard_runtime BYPASSRLS"],
      /mechaboard_runtime bypasses RLS/,
      false,
    ],
    [
      "mechaboard_runtime is a superuser",
      ["ALTER ROLE mechaboard_runtime SUPERUSER"],
      /mechaboard_runtime is a superuser/,
      true,
    ],
    [
      "mechaboard_runtime can create roles",
      ["ALTER ROLE mechaboard_runtime CREATEROLE"],
      /mechaboard_runtime can create roles/,
      false,
    ],
    [
      "mechaboard_runtime can create databases",
      ["ALTER ROLE mechaboard_runtime CREATEDB"],
      /mechaboard_runtime can create databases/,
      false,
    ],
    [
      "mechaboard_runtime owns a table",
      [
        `CREATE TABLE ${probe} (id int)`,
        "GRANT CREATE ON SCHEMA public TO mechaboard_runtime",
        `ALTER TABLE ${probe} OWNER TO mechaboard_runtime`,
      ],
      /mechaboard_runtime owns public\.zz_check_rls_probe/,
      true,
    ],
    [
      "mechaboard_runtime owns a function",
      ["ALTER FUNCTION app.shop_id() OWNER TO mechaboard_runtime"],
      /mechaboard_runtime owns function app\.shop_id\(\)/,
      true,
    ],
    [
      "mechaboard_runtime can switch to a role off its list",
      ["GRANT anon TO mechaboard_runtime"],
      /mechaboard_runtime can switch to anon/,
      true,
    ],
    [
      "mechaboard_runtime can switch, through a context's role, to app_onboarding",
      ["GRANT app_onboarding TO app_self"],
      /mechaboard_runtime can switch to app_onboarding/,
      false,
    ],
    [
      "mechaboard_runtime inherits what a context's role holds",
      ["GRANT app_user TO mechaboard_runtime WITH INHERIT TRUE"],
      /mechaboard_runtime inherits app_user/,
      false,
    ],
    [
      "mechaboard_runtime holds a privilege of its own",
      ["GRANT SELECT ON public.shops TO mechaboard_runtime"],
      /mechaboard_runtime holds a privilege on table shops/,
      false,
    ],
    [
      "mechaboard_runtime can run a SECURITY DEFINER function itself",
      ["GRANT EXECUTE ON FUNCTION app.member_contacts() TO mechaboard_runtime"],
      /mechaboard_runtime can run app\.member_contacts\(\), a SECURITY DEFINER function off its list/,
      false,
    ],
    [
      "app_self can run a SECURITY DEFINER function off its list",
      ["GRANT EXECUTE ON FUNCTION app.member_contacts() TO app_self"],
      /app_self can run app\.member_contacts\(\), a SECURITY DEFINER function off its list/,
      false,
    ],
    [
      "app_pilot can log in",
      ["ALTER ROLE app_pilot LOGIN"],
      /app_pilot can log in/,
      false,
    ],
    [
      "app_self bypasses RLS",
      ["ALTER ROLE app_self BYPASSRLS"],
      /app_self bypasses RLS/,
      false,
    ],
    [
      "app_onboarding can log in",
      ["ALTER ROLE app_onboarding LOGIN"],
      /app_onboarding can log in/,
      false,
    ],
    [
      "app_onboarding owns a table",
      [
        `CREATE TABLE ${probe} (id int)`,
        "GRANT CREATE ON SCHEMA public TO app_onboarding",
        `ALTER TABLE ${probe} OWNER TO app_onboarding`,
      ],
      /app_onboarding owns public\.zz_check_rls_probe/,
      true,
    ],
    [
      "app_onboarding owns a function off its list",
      ["ALTER FUNCTION app.shop_id() OWNER TO app_onboarding"],
      /app_onboarding owns function app\.shop_id\(\)/,
      true,
    ],
    [
      "app_onboarding can create in schema app",
      ["GRANT CREATE ON SCHEMA app TO app_onboarding"],
      /app_onboarding can create in schema app/,
      false,
    ],
    // Production logs in as mechaboard_runtime; the owner's switch to the contexts' roles is gone.
    [
      "the owner can switch to a context's role",
      ["GRANT app_user TO postgres_supabase WITH INHERIT FALSE, SET TRUE"],
      /postgres_supabase can switch to app_user; only mechaboard_runtime may/,
      false,
    ],
    [
      "anon can switch to a context's role",
      ["GRANT app_user TO anon"],
      /anon can switch to app_user/,
      false,
    ],
    // Run as the owner, it would act past RLS for whoever calls it.
    [
      "an onboarding function runs as the owner, not app_onboarding",
      [
        "ALTER FUNCTION app.create_shop(text, text, text, text) OWNER TO postgres_supabase",
      ],
      /app\.create_shop\(.*\) runs as postgres_supabase, not app_onboarding/,
      false,
    ],
    [
      "mechaboard_runtime can grant a context's role",
      ["GRANT app_user TO mechaboard_runtime WITH ADMIN OPTION"],
      /mechaboard_runtime can grant app_user/,
      false,
    ],
    [
      "a role but the owner can switch to app_onboarding",
      [
        "CREATE ROLE zz_check_rls_role NOLOGIN",
        "GRANT app_onboarding TO zz_check_rls_role",
      ],
      /zz_check_rls_role can switch to app_onboarding/,
      false,
    ],
    [
      "mechaboard_runtime owns the database",
      [`ALTER DATABASE ${database} OWNER TO mechaboard_runtime`],
      new RegExp(`mechaboard_runtime owns database ${database}`),
      true,
    ],
    [
      "a role can run a SECURITY DEFINER function in another schema it can use",
      [
        "CREATE SCHEMA zz_probe_schema",
        "CREATE FUNCTION zz_probe_schema.zz_fn() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT 1 $$",
        "GRANT USAGE ON SCHEMA zz_probe_schema TO app_user",
        "GRANT EXECUTE ON FUNCTION zz_probe_schema.zz_fn() TO app_user",
      ],
      /app_user can run zz_probe_schema\.zz_fn\(\), a SECURITY DEFINER function off its list/,
      false,
    ],
  ] as const)("fails when %s", async (_, statements, problem, superuser) => {
    expect(
      await problemsAs(superuser ? admin : pool, [...statements]),
    ).toContainEqual(expect.stringMatching(problem));
  });

  it("fails when a function in app does not pin its search_path", async () => {
    expect(
      await problemsAfter(
        "CREATE FUNCTION app.zz_probe() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$",
      ),
    ).toContainEqual(expect.stringMatching(/app\.zz_probe\(\) .*search_path/));
  });

  it.each(["phone", "email"])(
    "fails when app_user can read a person's %s (#19)",
    async (column) => {
      expect(
        await problemsAfter(
          `GRANT SELECT (${column}) ON public.profiles TO app_user`,
        ),
      ).toContainEqual(
        `app_user can read profiles.${column}; contacts go through app.member_contacts().`,
      );
    },
  );

  it.each(["phone", "id_number", "notes"])(
    "fails when app_user can read a customer's %s (R12)",
    async (column) => {
      expect(
        await problemsAfter(
          `GRANT SELECT (${column}) ON public.customers TO app_user`,
        ),
      ).toContainEqual(
        `app_user can read customers.${column}; contacts go through app.customer_contacts().`,
      );
    },
  );

  it("fails when PUBLIC may run a function of ours", async () => {
    expect(
      await problemsAfter(
        "GRANT EXECUTE ON FUNCTION app.rank(public.role) TO PUBLIC",
      ),
    ).toContainEqual(expect.stringMatching(/PUBLIC can run app\.rank\(/));
  });

  // A SECURITY DEFINER function runs as its owner, so app_user runs only those on its list.
  it.each([
    ["one that takes arguments", "person uuid", "uuid"],
    ["one that takes none", "", ""],
  ])(
    "fails when app_user can run a SECURITY DEFINER function off the list: %s",
    async (_, args, types) => {
      expect(
        await problemsAfter(
          `CREATE FUNCTION app.zz_probe(${args}) RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT 1 $$`,
          `GRANT EXECUTE ON FUNCTION app.zz_probe(${types}) TO app_user`,
        ),
      ).toContainEqual(
        `app_user can run app.zz_probe(${args}), a SECURITY DEFINER function off its list (DEFINER_FUNCTIONS in tools/db/rls-rules.mjs).`,
      );
    },
  );

  describe("a foreign key between two shops' tables", () => {
    const table = (fk: string) =>
      `CREATE TABLE ${probe} (id uuid PRIMARY KEY, shop_id uuid NOT NULL, invitation_id uuid, ${fk})`;
    it("fails without shop_id: a row could point to another shop's", async () => {
      expect(
        await problemsAfter(
          table(
            "FOREIGN KEY (invitation_id) REFERENCES public.invitations (id)",
          ),
        ),
      ).toContainEqual(
        expect.stringMatching(
          /zz_check_rls_probe: foreign key .* to invitations does not pair shop_id/,
        ),
      );
    });

    it("passes with shop_id on both sides", async () => {
      expect(
        await problemsAfter(
          table(
            "FOREIGN KEY (shop_id, invitation_id) REFERENCES public.invitations (shop_id, id)",
          ),
        ),
      ).not.toContainEqual(expect.stringMatching(/foreign key/));
    });
  });

  it("the command exits with an error and names the problem", () => {
    // Committed for the command's own connection, and dropped whatever happens.
    const c = new pg.Client({ connectionString: process.env.DIRECT_URL });
    const run = async () => {
      await c.connect();
      await c.query(`DROP TABLE IF EXISTS ${probe}`);
      await c.query(`CREATE TABLE ${probe} (shop_id uuid)`);
      await c.query(`ALTER TABLE ${probe} ENABLE ROW LEVEL SECURITY`);
      try {
        execFileSync("node", ["tools/db/check-rls.mjs"], {
          env: { ...process.env, DIRECT_URL: process.env.DIRECT_URL },
          stdio: "pipe",
          encoding: "utf8",
        });
        return { status: 0, stderr: "" };
      } catch (e) {
        const err = e as { status: number; stderr: string };
        return { status: err.status, stderr: err.stderr };
      } finally {
        await c.query(`DROP TABLE IF EXISTS ${probe}`);
        await c.end();
      }
    };
    return run().then((r) => {
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/zz_check_rls_probe.*not forced/);
    });
  });
});

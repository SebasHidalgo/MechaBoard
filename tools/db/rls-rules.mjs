// What db:check-rls requires of the database: one line per problem, none is a pass (tests/db/check-rls.test.ts).

const API_ROLES = ["anon", "authenticated"];
const TABLE_PRIVS = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER";

// The triggers that hold the membership rules and write the audit trail (prisma/sql/bootstrap.sql),
// each on its own table, enabled for ordinary writes ('O') or always ('A').
export const REQUIRED_TRIGGERS = [
  "memberships.memberships_guard",
  "memberships.memberships_log",
  "memberships.memberships_owner_limit",
  "invitations.invitations_dates",
  "invitations.invitations_guard",
  "invitations.invitations_log",
  "invitations.invitations_supersede",
  "invitation_emails.invitation_emails_sender",
  "invitation_emails.invitation_emails_guard",
  "invitation_emails.invitation_emails_log",
  "shops.shops_guard",
];

// A person's contact columns, which app_user never reads.
export const CONTACT_COLUMNS = ["phone", "email"];

// The SECURITY DEFINER functions each role the app runs as may run, as their owner; nothing else.
// Each answers only for the request's own context (app.shop_id, app.profile_id).
export const DEFINER_FUNCTIONS = {
  app_user: [
    "app.member_contacts()",
    "app.record_invitation_email(email_id uuid, answer invitation_email_status)",
  ],
};

/** @param {import("pg").ClientBase} db */
export async function findProblems(db) {
  const problems = [];

  // app_user is what RLS relies on: present, no login, no superuser, no BYPASSRLS, no role or
  // database creation, and owner of nothing (an owner skips RLS unless it is forced).
  const role = (
    await db.query(
      `SELECT oid, rolsuper, rolbypassrls, rolcanlogin, rolcreaterole, rolcreatedb
       FROM pg_roles WHERE rolname = 'app_user'`,
    )
  ).rows[0];
  if (!role) problems.push("app_user is missing: run the bootstrap.");
  else {
    if (role.rolcanlogin) problems.push("app_user can log in.");
    if (role.rolsuper) problems.push("app_user is a superuser.");
    if (role.rolbypassrls) problems.push("app_user bypasses RLS.");
    if (role.rolcreaterole) problems.push("app_user can create roles.");
    if (role.rolcreatedb) problems.push("app_user can create databases.");
    const owned = await db.query(
      `SELECT n.nspname || '.' || c.relname AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relowner = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
       ORDER BY 1`,
      [role.oid],
    );
    for (const r of owned.rows) problems.push(`app_user owns ${r.name}.`);
    const ownedFunctions = await db.query(
      `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE p.proowner = $1 ORDER BY 1`,
      [role.oid],
    );
    for (const f of ownedFunctions.rows)
      problems.push(`app_user owns function ${f.name}.`);
    // No role to inherit from, and no TRUNCATE or TRIGGER, which skip or rewrite the rules.
    const memberOf = await db.query(
      `SELECT r.rolname AS name FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
       WHERE m.member = $1 ORDER BY 1`,
      [role.oid],
    );
    for (const r of memberOf.rows)
      problems.push(`app_user is a member of ${r.name}.`);
    const rewrite = await db.query(
      `SELECT c.relname AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
         AND has_table_privilege($1::oid, c.oid, 'TRUNCATE,TRIGGER')
       ORDER BY 1`,
      [role.oid],
    );
    for (const r of rewrite.rows)
      problems.push(`app_user can truncate or add triggers to ${r.name}.`);
  }

  // Nobody the app or the Data API runs as can replace what is in schema app (app.shop_id() and the guards).
  const appSchema = await db.query(
    `SELECT r.rolname AS role, n.nspowner = r.oid AS owns,
       has_schema_privilege(r.oid, n.oid, 'CREATE') AS creates
     FROM pg_namespace n CROSS JOIN pg_roles r
     WHERE n.nspname = 'app' AND r.rolname = ANY($1)
     ORDER BY 1`,
    [["app_user", ...API_ROLES]],
  );
  for (const s of appSchema.rows)
    if (s.owns) problems.push(`${s.role} owns schema app.`);
    else if (s.creates) problems.push(`${s.role} can create in schema app.`);

  // Every table in public has RLS on.
  const tables = await db.query(`
    SELECT c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
    ORDER BY 1`);
  for (const r of tables.rows) problems.push(`${r.name}: RLS is off.`);

  // A shop's table (a shop_id column) is also forced, and app_user has a policy on it. Forced, it is
  // read outside withShop (sign-in, onboarding) only because its owner bypasses RLS.
  const shopTables = await db.query(`
    SELECT c.relname AS name, c.relforcerowsecurity AS forced,
      pg_get_userbyid(c.relowner) AS owner,
      (SELECT r.rolsuper OR r.rolbypassrls FROM pg_roles r WHERE r.oid = c.relowner) AS bypass,
      EXISTS (
        SELECT 1 FROM pg_policy p
        WHERE p.polrelid = c.oid
          AND (p.polroles = '{0}' OR (SELECT oid FROM pg_roles WHERE rolname = 'app_user') = ANY (p.polroles))
      ) AS policy
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'shop_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    ORDER BY 1`);
  for (const t of shopTables.rows) {
    if (!t.forced) problems.push(`${t.name}: RLS is not forced.`);
    if (!t.policy) problems.push(`${t.name}: no policy for app_user.`);
    if (!t.bypass)
      problems.push(
        `${t.name}: its owner ${t.owner} does not bypass RLS; with RLS forced, the app's owner connection would read none of its rows.`,
      );
  }

  // Supabase's Data API roles hold no privilege in public: direct, through PUBLIC or inherited.
  // MAINTAIN exists from PostgreSQL 17; older servers reject the name.
  const version = (
    await db.query("SELECT current_setting('server_version_num')::int AS v")
  ).rows[0].v;
  const leaks = await db.query(
    `
    SELECT r.rolname AS role, 'table ' || c.relname AS object
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN pg_roles r
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND r.rolname = ANY($1)
      AND (
        has_table_privilege(r.oid, c.oid, $2)
        -- A column grant (e.g. SELECT(name)) is invisible to has_table_privilege.
        OR has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
      )
    UNION ALL
    SELECT r.rolname, 'sequence ' || c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN pg_roles r
    WHERE n.nspname = 'public' AND c.relkind = 'S' AND r.rolname = ANY($1)
      AND has_sequence_privilege(r.oid, c.oid, 'USAGE,SELECT,UPDATE')
    UNION ALL
    SELECT r.rolname, 'function ' || p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN pg_roles r
    WHERE n.nspname = 'public' AND r.rolname = ANY($1)
      AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
    ORDER BY 1, 2`,
    [API_ROLES, version >= 170000 ? `${TABLE_PRIVS},MAINTAIN` : TABLE_PRIVS],
  );
  for (const l of leaks.rows)
    problems.push(`${l.role} holds a privilege on ${l.object}.`);

  // The guards and the trail's writers are in place, and only they write the trail.
  const triggers = (
    await db.query(`
      SELECT c.relname || '.' || t.tgname AS name
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgenabled IN ('O', 'A')`)
  ).rows.map((r) => r.name);
  for (const t of REQUIRED_TRIGGERS)
    if (!triggers.includes(t))
      problems.push(`Trigger ${t} is missing or disabled.`);
  if (role) {
    const trail = await db.query(
      "SELECT has_table_privilege('app_user', 'public.membership_events', 'INSERT,UPDATE,DELETE,TRUNCATE') AS w",
    );
    if (trail.rows[0].w)
      problems.push(
        "app_user can write membership_events; only the triggers may.",
      );
  }

  // Functions in app, and any SECURITY DEFINER one in public, pin their search_path: nothing can
  // shadow the objects they use. An extension's own functions are its maintainers'.
  const loose = await db.query(`
    SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE (n.nspname = 'app' OR (p.prosecdef AND n.nspname = 'public'))
      AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%'
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
      )
    ORDER BY 1`);
  for (const f of loose.rows)
    problems.push(`${f.name} does not pin its search_path.`);

  // A colleague's contacts reach app_user only through app.member_contacts() (#19).
  if (role) {
    const contacts = await db.query(
      `SELECT a.attname AS col FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = ANY($1)
         AND has_column_privilege('app_user', a.attrelid, a.attnum, 'SELECT')
       ORDER BY 1`,
      [CONTACT_COLUMNS],
    );
    for (const c of contacts.rows)
      problems.push(
        `app_user can read profiles.${c.col}; contacts go through app.member_contacts().`,
      );
  }

  // Our functions run only for the roles granted them, never for PUBLIC.
  const runners = await db.query(`
    SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('app', 'public')
      AND EXISTS (
        SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
      )
    ORDER BY 1`);
  for (const f of runners.rows) problems.push(`PUBLIC can run ${f.name}.`);

  // A SECURITY DEFINER function runs as its owner: each role the app runs as runs only its own list.
  // A trigger's function cannot be called; one in a schema the role cannot use cannot either.
  const definers = await db.query(
    `SELECT r.rolname AS role,
       n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     CROSS JOIN pg_roles r
     WHERE r.rolname = ANY($1) AND p.prosecdef
       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
       AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
       AND has_schema_privilege(r.oid, n.oid, 'USAGE')
       AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
     ORDER BY 1, 2`,
    [Object.keys(DEFINER_FUNCTIONS)],
  );
  for (const f of definers.rows)
    if (!DEFINER_FUNCTIONS[f.role].includes(f.name))
      problems.push(
        `${f.role} can run ${f.name}, a SECURITY DEFINER function off its list (DEFINER_FUNCTIONS in tools/db/rls-rules.mjs).`,
      );

  // A row points only to rows of its own shop: a foreign key from one shop's table to another's
  // pairs shop_id with shop_id. Foreign keys skip row security, so RLS cannot hold this.
  const pointers = await db.query(`
    SELECT c.relname AS name, f.relname AS target, k.conname AS fk
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_class f ON f.oid = k.confrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute cs ON cs.attrelid = c.oid AND cs.attname = 'shop_id' AND NOT cs.attisdropped
    JOIN pg_attribute fs ON fs.attrelid = f.oid AND fs.attname = 'shop_id' AND NOT fs.attisdropped
    WHERE k.contype = 'f' AND n.nspname = 'public'
      AND NOT EXISTS (
        SELECT 1 FROM unnest(k.conkey, k.confkey) AS pair(own, other)
        WHERE pair.own = cs.attnum AND pair.other = fs.attnum
      )
    ORDER BY 1, 3`);
  for (const p of pointers.rows)
    problems.push(
      `${p.name}: foreign key ${p.fk} to ${p.target} does not pair shop_id with its shop_id.`,
    );

  return problems;
}

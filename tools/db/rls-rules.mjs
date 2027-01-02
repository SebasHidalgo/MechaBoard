// What db:check-rls requires of the database: one line per problem, none is a pass (tests/db/check-rls.test.ts).
import { RUNTIME_ROLE } from "./runtime-role.mjs";

const API_ROLES = ["anon", "authenticated"];
// The roles the app runs as (one per context) and the one that owns the onboarding functions.
const APP_ROLES = [
  "app_user",
  "app_self",
  "app_pilot",
  "app_form",
  "app_job",
  "app_operator",
  "app_guest",
  "app_catalog",
  "app_onboarding",
];
// The contexts' roles the role the app logs in as may switch to.
const RUNTIME_SWITCHES = [
  "app_catalog",
  "app_form",
  "app_guest",
  "app_job",
  "app_operator",
  "app_pilot",
  "app_self",
  "app_user",
];
const TABLE_PRIVS = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER";
// Auth's own role runs the Before User Created hook, and nothing else of ours (bootstrap.sql, section 15).
const AUTH_HOOK_ROLE = "supabase_auth_admin";
const AUTH_HOOK = "app.before_user_created(event jsonb)";

// The triggers that hold the membership rules and write the audit trail (prisma/sql/bootstrap.sql).
export const REQUIRED_TRIGGERS = [
  "memberships.memberships_guard",
  "memberships.memberships_log",
  "memberships.memberships_orders",
  "memberships.memberships_admin_only",
  "platform_admins.platform_admins_admin_only",
  "invitations.invitations_dates",
  "invitations.invitations_guard",
  "invitations.invitations_log",
  "invitations.invitations_supersede",
  "invitation_emails.invitation_emails_sender",
  "invitation_emails.invitation_emails_guard",
  "invitation_emails.invitation_emails_log",
  "shops.shops_guard",
  "shop_invitations.shop_invitations_dates",
  "shop_invitations.shop_invitations_guard",
  "shop_invitations.shop_invitations_kind",
  "shop_invitations.shop_invitations_log",
  "shop_invitation_emails.shop_invitation_emails_sender",
  "shop_invitation_emails.shop_invitation_emails_guard",
  "shop_invitation_emails.shop_invitation_emails_log",
  "form_submissions.form_submissions_sweep",
  "form_reloads.form_reloads_guard",
  "form_reloads.form_reloads_sweep",
  "code_requests.code_requests_guard",
  "profiles.profiles_link",
  "profiles.profiles_account",
  "app.accounts.accounts_profile",
  "customers.customers_guard",
  "customers.customers_log",
  "vehicles.vehicles_guard",
  "vehicles.vehicles_log",
  "receptions.receptions_guard",
  "receptions.receptions_log",
  "receptions.receptions_order",
  "receptions.receptions_order_change",
  "work_order_events.work_order_events_guard",
  "reception_conflicts.reception_conflicts_guard",
  "reception_photos.reception_photos_guard",
  "reception_links.reception_links_guard",
  "reception_photos.reception_photos_gone",
  "reception_evidence.reception_evidence_gone",
  "customers.live_signal",
  "vehicles.live_signal",
  "receptions.live_signal",
  "reception_photos.live_signal",
  "work_orders.live_signal",
  "memberships.live_signal",
  "invitations.live_signal",
  "invitation_emails.live_signal",
];

// No app role writes these: the trails and histories are the triggers', the admins Supabase's SQL editor's, the catalog the deploy's, its decisions app.catalog_entry_decide's and app.catalog_name_decide's.
const READ_ONLY_TABLES = [
  "admin_events",
  "customer_events",
  "membership_events",
  "platform_admins",
  "shop_counters",
  "vehicle_catalog_decisions",
  "vehicle_catalog_misses",
  "vehicle_catalog_state",
  "vehicle_makes",
  "vehicle_model_types",
  "vehicle_models",
  "vehicle_owners",
  "work_orders",
];

// Each contact table's way in, by its function's prefix.
const CONTACTS_FUNCTION = {
  profiles: "member",
  customers: "customer",
  receptions: "reception",
};
// The contact columns app_user never reads: a colleague's, a customer's, and the phone of whoever brought a vehicle in (docs/f2.md, R12).
export const CONTACT_COLUMNS = {
  profiles: ["phone", "email"],
  customers: [
    "phone",
    "email",
    "id_type",
    "id_number",
    "contact_name",
    "contact_phone",
    "notes",
    "search_phone",
  ],
  receptions: ["brought_by_phone", "accepted_email"],
};

// The functions app_onboarding owns, and runs as when app_self calls them; it owns nothing else.
const ONBOARDING = [
  "app.accept_email_invitation(invitation uuid)",
  "app.accept_invitation(link_hash text, account_email text)",
  "app.create_profile(link_hash text, person_name text, form role_form)",
  "app.create_shop(link_hash text, shop_name text, shop_canton text, shop_phone text)",
  "app.invitation_offer(link_hash text)",
  "app.pending_invitations()",
  "app.shop_invitation_offer(link_hash text)",
];
const OWNED_FUNCTIONS = { app_onboarding: ONBOARDING };

// What the Data API's roles may run of ours: Realtime's policies ask the one, Storage's the others (docs/realtime.md; docs/f2.md, R9, R10).
export const API_FUNCTIONS = {
  anon: ["app.link_file_allowed(file text)"],
  authenticated: [
    "app.live_allowed(topic text, extension text)",
    "app.photo_file_allowed(name text, op text)",
    "app.photo_file_gone(name text, sender text)",
  ],
};
// Our policies on Realtime's messages, when Realtime is there; any other would widen who hears what.
const LIVE_POLICIES = ["live_hear", "live_track"];
// Our policies on Storage's objects, when Storage is there; any other would open a file to someone (F2-I, F2-J).
const STORAGE_POLICIES = [
  "reception_photos_read",
  "reception_photos_write",
  "reception_photos_delete",
  "reception_photos_link_read",
];

// The SECURITY DEFINER functions each role the app runs as may run, as their owner; nothing else.
export const DEFINER_FUNCTIONS = {
  // Nothing itself: it runs these only as one of its contexts' roles.
  mechaboard_runtime: [],
  app_user: [
    "app.correction_contacts(ids uuid[])",
    "app.customer_conflicts(phone_input text, id_kind id_type, id_input text, except_customer uuid)",
    "app.customer_email_twins(email_input text, except_customer uuid)",
    "app.customer_contacts(ids uuid[])",
    // Only whether a customer has an email (MB050), to who makes links, in their own shop.
    "app.customer_has_email(shop uuid, customer uuid)",
    // Refuses anyone but an owner, in the caller's own shop (MB030).
    "app.customer_export(customer uuid)",
    "app.has_owner(shop uuid)",
    "app.hold_shop(shop uuid)",
    "app.is_member()",
    "app.member_contacts()",
    // Refuses any caller but the receptions guard, in the caller's own shop.
    "app.next_reception_number(shop uuid)",
    // Answers only for the request's own shop and role.
    "app.photo_seen(shop uuid, reception uuid)",
    // Only whether a photo must stay (MB044), for the guard of a delete the caller may already make.
    "app.photo_kept(shop uuid, reception uuid)",
    "app.reception_contacts(ids uuid[])",
    // Only counts the caller's own checks, in the caller's own shop.
    "app.record_id_check(id_kind id_type, id_key text)",
    "app.record_invitation_email(email_id uuid, answer invitation_email_status)",
    "app.search_customers(query text, by_phone boolean, by_id boolean)",
    "app.search_key(input text)",
  ],
  app_self: [...ONBOARDING, "app.admin_listed()", "app.was_removed()"],
  app_onboarding: [
    ...ONBOARDING,
    "app.has_owner(shop uuid)",
    "app.hold_shop(shop uuid)",
    "app.verified_email()",
  ],
  app_pilot: [
    "app.pilot_requests_since(hash text, since timestamp with time zone)",
  ],
  app_form: [],
  app_catalog: [],
  app_job: [
    // Retention's daily pass (F2-K2): only for the job of that name, and only who is due.
    "app.notice_due_customers(most integer)",
    "app.erase_due_customer(shop uuid, customer uuid)",
    "app.delete_abandoned_accounts()",
    "app.delete_empty_accounts(account uuid)",
    "app.pilot_ip_hashes_due()",
    "app.prune_auth_log()",
    "app.queue_stray_photo_files()",
  ],
  app_guest: [
    "app.allow_signup(link_hash text, address text)",
    "app.code_requests_since(ip text, address text, since timestamp with time zone)",
    // A customer's link (F2-J): only the receipt's fields, a try counted and limited; after a code, within a session (F2-J4).
    "app.link_code_check(link_hash text, ip text, code_hash text, session_hash text, remember boolean, current_hash text)",
    "app.link_code_failed(link_hash text, code uuid)",
    "app.link_code_new(link_hash text, ip text, code_hash text)",
    "app.link_gate(link_hash text, ip text, session_hash text)",
    "app.link_session_end(link_hash text, session_hash text)",
    "app.link_tries_since(ip text, since timestamp with time zone)",
    "app.reception_accept(link_hash text, ip text, session_hash text, name text, seen text, notice text)",
    "app.reception_receipt(link_hash text, ip text, file_key text, session_hash text)",
    "app.reception_receipt_photo(link_hash text, ip text, photo uuid, file_key text, session_hash text)",
    "app.shop_invitation_offer(link_hash text)",
    "app.sign_in_allowed(address text)",
    "app.team_link_allows(link_hash text, address text)",
  ],
  app_operator: [
    "app.admin_address_kind(address text)",
    "app.admin_names(people uuid[])",
    "app.admin_shops()",
    "app.catalog_decided()",
    "app.catalog_entries()",
    "app.catalog_entry_decide(for_entry uuid, shown integer, decision catalog_answer, to_make text, to_model text, new_make text, new_model text, offer boolean)",
    "app.catalog_makes()",
    "app.catalog_matches(query text, for_type vehicle_type)",
    "app.catalog_name_decide(for_model text, shown integer, decision catalog_answer, new_name text)",
    "app.catalog_names(for_model text)",
    "app.is_admin()",
    "app.record_shop_invitation_email(email_id uuid, answer invitation_email_status)",
  ],
};

/** @param {import("pg").ClientBase} db */
export async function findProblems(db) {
  const problems = [];

  // The roles RLS relies on (bootstrap.sql, section 2); every rule is listed in docs/tenancy.md.
  const roles = (
    await db.query(
      `SELECT rolname AS name, oid, rolsuper, rolbypassrls, rolcanlogin, rolcreaterole, rolcreatedb,
         rolreplication
       FROM pg_roles WHERE rolname = ANY($1)`,
      [[...APP_ROLES, RUNTIME_ROLE]],
    )
  ).rows;
  const present = new Map(roles.map((r) => [r.name, r]));
  for (const name of [...APP_ROLES, RUNTIME_ROLE]) {
    const role = present.get(name);
    if (!role) {
      problems.push(`${name} is missing: run the bootstrap.`);
      continue;
    }
    if (role.rolcanlogin && name !== RUNTIME_ROLE)
      problems.push(`${name} can log in.`);
    if (role.rolsuper) problems.push(`${name} is a superuser.`);
    if (role.rolbypassrls) problems.push(`${name} bypasses RLS.`);
    if (role.rolcreaterole) problems.push(`${name} can create roles.`);
    if (role.rolcreatedb) problems.push(`${name} can create databases.`);
    if (role.rolreplication) problems.push(`${name} can replicate.`);
    const owned = await db.query(
      `SELECT n.nspname || '.' || c.relname AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relowner = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
       UNION ALL
       SELECT 'schema ' || nspname FROM pg_namespace WHERE nspowner = $1
       UNION ALL
       SELECT 'database ' || datname FROM pg_database WHERE datdba = $1
       ORDER BY 1`,
      [role.oid],
    );
    for (const r of owned.rows) problems.push(`${name} owns ${r.name}.`);
    const ownedFunctions = await db.query(
      `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE p.proowner = $1 ORDER BY 1`,
      [role.oid],
    );
    for (const f of ownedFunctions.rows)
      if (!(OWNED_FUNCTIONS[name] ?? []).includes(f.name))
        problems.push(`${name} owns function ${f.name}.`);
    if (name !== RUNTIME_ROLE) {
      const memberOf = await db.query(
        `SELECT r.rolname AS name FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
         WHERE m.member = $1 ORDER BY 1`,
        [role.oid],
      );
      for (const r of memberOf.rows)
        problems.push(`${name} is a member of ${r.name}.`);
    }
    const rewrite = await db.query(
      `SELECT c.relname AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
         AND has_table_privilege($1::oid, c.oid, 'TRUNCATE,TRIGGER')
       ORDER BY 1`,
      [role.oid],
    );
    for (const r of rewrite.rows)
      problems.push(`${name} can truncate or add triggers to ${r.name}.`);
  }

  // mechaboard_runtime only switches to its contexts' roles (through any chain), and inherits none.
  if (present.has(RUNTIME_ROLE)) {
    const reach = await db.query(
      `SELECT r.rolname AS name, pg_has_role($1::name, r.oid, 'SET') AS sets,
         pg_has_role($1::name, r.oid, 'USAGE') AS inherits
       FROM pg_roles r WHERE r.rolname <> $1 ORDER BY 1`,
      [RUNTIME_ROLE],
    );
    for (const r of reach.rows) {
      if (r.sets && !RUNTIME_SWITCHES.includes(r.name))
        problems.push(
          `${RUNTIME_ROLE} can switch to ${r.name}; only to ${RUNTIME_SWITCHES.join(", ")}.`,
        );
      if (r.inherits)
        problems.push(`${RUNTIME_ROLE} inherits ${r.name}'s privileges.`);
    }
    for (const s of RUNTIME_SWITCHES)
      if (!reach.rows.some((r) => r.name === s && r.sets))
        problems.push(`${RUNTIME_ROLE} cannot switch to ${s}.`);
    // Nor grants any role: with an admin option it could hand its contexts' roles to others.
    const admins = await db.query(
      `SELECT r.rolname AS name FROM pg_auth_members m
       JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
       WHERE u.rolname = $1 AND m.admin_option ORDER BY 1`,
      [RUNTIME_ROLE],
    );
    for (const r of admins.rows)
      problems.push(`${RUNTIME_ROLE} can grant ${r.name}.`);
  }
  // Only the owner switches to app_onboarding; its functions run as it, not the owner, who skips RLS.
  const onboarders = await db.query(
    `SELECT r.rolname AS name FROM pg_roles r, pg_roles o
     WHERE o.rolname = 'app_onboarding' AND r.oid <> o.oid AND r.rolname <> current_user
       AND NOT r.rolsuper AND pg_has_role(r.oid, o.oid, 'SET')
     ORDER BY 1`,
  );
  for (const r of onboarders.rows)
    problems.push(
      `${r.name} can switch to app_onboarding; only the owner may, to hand it its functions.`,
    );
  const onboarding = await db.query(
    `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name,
       pg_get_userbyid(p.proowner) AS owner
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'app'`,
  );
  for (const f of OWNED_FUNCTIONS.app_onboarding) {
    const found = onboarding.rows.find((r) => r.name === f);
    if (!found) problems.push(`${f} is missing: run the bootstrap.`);
    else if (found.owner !== "app_onboarding")
      problems.push(`${f} runs as ${found.owner}, not app_onboarding.`);
  }
  // Nobody else switches to the contexts' roles, the owner included (superusers skip every check).
  const switchers = await db.query(
    `SELECT r.rolname AS who, c.rolname AS target
     FROM pg_roles r CROSS JOIN pg_roles c
     WHERE c.rolname = ANY($1) AND r.oid <> c.oid AND r.rolname <> ALL($2)
       AND NOT r.rolsuper AND pg_has_role(r.oid, c.oid, 'SET')
     ORDER BY 1, 2`,
    [RUNTIME_SWITCHES, [RUNTIME_ROLE, ...API_ROLES]],
  );
  for (const s of switchers.rows)
    problems.push(
      `${s.who} can switch to ${s.target}; only ${RUNTIME_ROLE} may.`,
    );
  const apiReach = await db.query(
    `SELECT a.rolname AS api, r.rolname AS name
     FROM pg_roles a CROSS JOIN pg_roles r
     WHERE a.rolname = ANY($1) AND r.rolname = ANY($2) AND pg_has_role(a.oid, r.oid, 'SET')
     ORDER BY 1, 2`,
    [API_ROLES, [...APP_ROLES, RUNTIME_ROLE]],
  );
  for (const r of apiReach.rows)
    problems.push(`${r.api} can switch to ${r.name}.`);

  // Nobody the app, the Data API or Auth runs as can replace what is in schema app (app.shop_id() and the guards).
  const appSchema = await db.query(
    `SELECT r.rolname AS role, n.nspowner = r.oid AS owns,
       has_schema_privilege(r.oid, n.oid, 'CREATE') AS creates
     FROM pg_namespace n CROSS JOIN pg_roles r
     WHERE n.nspname = 'app' AND r.rolname = ANY($1)
     ORDER BY 1`,
    [[...APP_ROLES, RUNTIME_ROLE, ...API_ROLES, AUTH_HOOK_ROLE]],
  );
  for (const s of appSchema.rows)
    if (s.owns) problems.push(`${s.role} owns schema app.`);
    else if (s.creates) problems.push(`${s.role} can create in schema app.`);

  // Auth's role runs the hook, which refuses uninvited accounts, and no other function or table of ours.
  const authRole = await db.query(
    "SELECT oid FROM pg_roles WHERE rolname = $1",
    [AUTH_HOOK_ROLE],
  );
  if (authRole.rows.length) {
    const [{ oid }] = authRole.rows;
    const runs = await db.query(
      `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('app', 'public') AND has_function_privilege($1::oid, p.oid, 'EXECUTE')
         AND NOT EXISTS (
           SELECT 1 FROM pg_depend d
           WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
       ORDER BY 1`,
      [oid],
    );
    if (!runs.rows.some((r) => r.name === AUTH_HOOK))
      problems.push(
        `${AUTH_HOOK_ROLE} cannot run ${AUTH_HOOK}: Auth would refuse every sign-up. Run the bootstrap.`,
      );
    for (const r of runs.rows)
      if (r.name !== AUTH_HOOK)
        problems.push(
          `${AUTH_HOOK_ROLE} can run ${r.name}; only ${AUTH_HOOK}.`,
        );
    const holds = await db.query(
      `SELECT c.relname AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
         AND (has_table_privilege($1::oid, c.oid, $2)
              OR has_any_column_privilege($1::oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
       ORDER BY 1`,
      [oid, TABLE_PRIVS],
    );
    for (const r of holds.rows)
      problems.push(`${AUTH_HOOK_ROLE} holds a privilege on table ${r.name}.`);
  }

  // Every table in public has RLS on.
  const tables = await db.query(`
    SELECT c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
    ORDER BY 1`);
  for (const r of tables.rows) problems.push(`${r.name}: RLS is off.`);

  // A table with shop_id is also forced, with an app_user policy and an owner that bypasses RLS.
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
        `${t.name}: its owner ${t.owner} does not bypass RLS; with RLS forced, the owner's connection (deploys, the tests' setup) would read none of its rows.`,
      );
  }

  // The Data API's roles and the runtime role hold nothing in public; PG < 17 rejects MAINTAIN.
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
    [
      [...API_ROLES, RUNTIME_ROLE],
      version >= 170000 ? `${TABLE_PRIVS},MAINTAIN` : TABLE_PRIVS,
    ],
  );
  for (const l of leaks.rows)
    problems.push(`${l.role} holds a privilege on ${l.object}.`);

  // Tables in schema app (an account's link to its Auth user) are the owner's alone.
  const links = await db.query(
    `SELECT r.rolname AS role, 'app.' || c.relname AS name
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     CROSS JOIN pg_roles r
     WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND r.rolname = ANY($1)
       AND (has_table_privilege(r.oid, c.oid, $2)
            OR has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
     ORDER BY 1, 2`,
    [
      [...APP_ROLES, RUNTIME_ROLE, ...API_ROLES, AUTH_HOOK_ROLE],
      version >= 170000 ? `${TABLE_PRIVS},MAINTAIN` : TABLE_PRIVS,
    ],
  );
  for (const l of links.rows)
    problems.push(`${l.role} holds a privilege on table ${l.name}.`);

  // The guards and the trail's writers are in place, and only they write the trail.
  const triggers = (
    await db.query(`
      SELECT CASE WHEN n.nspname = 'app' THEN 'app.' ELSE '' END || c.relname || '.' || t.tgname AS name
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public', 'app') AND NOT t.tgisinternal AND t.tgenabled IN ('O', 'A')`)
  ).rows.map((r) => r.name);
  for (const t of REQUIRED_TRIGGERS)
    if (!triggers.includes(t))
      problems.push(`Trigger ${t} is missing or disabled.`);
  // The trails are the triggers' to write; the platform's admins, only Supabase's SQL editor's.
  const trail = await db.query(
    `SELECT r.rolname AS name, c.relname AS tbl FROM pg_roles r
     CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE r.rolname = ANY($1) AND n.nspname = 'public' AND c.relname = ANY($2)
       AND (has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
            OR has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE'))
     ORDER BY 1, 2`,
    [[...APP_ROLES, RUNTIME_ROLE], READ_ONLY_TABLES],
  );
  for (const r of trail.rows)
    problems.push(
      `${r.name} can write ${r.tbl}; ${r.tbl === "platform_admins" ? "only Supabase's SQL editor may" : "only the triggers may"}.`,
    );

  // Functions in app, and SECURITY DEFINER ones in public, pin search_path; extensions' own aside.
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

  // Contacts reach app_user only through app.member_contacts() (#19) and app.customer_contacts() (R12).
  if (present.has("app_user"))
    for (const [table, columns] of Object.entries(CONTACT_COLUMNS)) {
      const contacts = await db.query(
        `SELECT a.attname AS col FROM pg_attribute a
         WHERE a.attrelid = to_regclass('public.' || $1) AND a.attname = ANY($2)
           AND has_column_privilege('app_user', a.attrelid, a.attnum, 'SELECT')
         ORDER BY 1`,
        [table, columns],
      );
      for (const c of contacts.rows)
        problems.push(
          `app_user can read ${table}.${c.col}; contacts go through app.${CONTACTS_FUNCTION[table]}_contacts().`,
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

  // The Data API's roles run only their few functions of ours.
  const apiRuns = await db.query(
    `SELECT r.rolname AS role,
       n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace CROSS JOIN pg_roles r
     WHERE n.nspname IN ('app', 'public') AND r.rolname = ANY($1)
       AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
       AND NOT EXISTS (
         SELECT 1 FROM pg_depend d
         WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     ORDER BY 1, 2`,
    [API_ROLES],
  );
  for (const f of apiRuns.rows)
    if (!API_FUNCTIONS[f.role].includes(f.name))
      problems.push(
        `${f.role} can run ${f.name}; only what API_FUNCTIONS in tools/db/rls-rules.mjs lists.`,
      );

  // Realtime's messages, when Realtime is there, are heard and tracked only through our policies.
  const live = await db.query(
    "SELECT to_regclass('realtime.messages')::oid AS oid",
  );
  if (live.rows[0].oid) {
    const policies = (
      await db.query("SELECT polname FROM pg_policy WHERE polrelid = $1", [
        live.rows[0].oid,
      ])
    ).rows.map((r) => r.polname);
    for (const p of LIVE_POLICIES)
      if (!policies.includes(p))
        problems.push(
          `realtime.messages: policy ${p} is missing; run the bootstrap.`,
        );
    for (const p of policies)
      if (!LIVE_POLICIES.includes(p))
        problems.push(
          `realtime.messages: policy ${p} is not ours; it may let someone hear another shop.`,
        );
  }

  // Storage's objects, when Storage is there, are read and written only through our policies.
  const files = await db.query(
    "SELECT to_regclass('storage.objects')::oid AS oid",
  );
  if (files.rows[0].oid) {
    const policies = (
      await db.query("SELECT polname FROM pg_policy WHERE polrelid = $1", [
        files.rows[0].oid,
      ])
    ).rows.map((r) => r.polname);
    for (const p of STORAGE_POLICIES)
      if (!policies.includes(p))
        problems.push(
          `storage.objects: policy ${p} is missing; run the bootstrap.`,
        );
    for (const p of policies)
      if (!STORAGE_POLICIES.includes(p))
        problems.push(
          `storage.objects: policy ${p} is not ours; it may open a photo to someone.`,
        );
  }

  // Each role the app runs as may run only the SECURITY DEFINER functions on its list.
  const definers = await db.query(
    `SELECT r.rolname AS role,
       n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     CROSS JOIN pg_roles r
     WHERE r.rolname = ANY($1) AND p.prosecdef
       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
       AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
       -- In our schemas, EXECUTE alone counts (USAGE may come later); elsewhere, only what it can reach.
       AND (n.nspname IN ('app', 'public') OR has_schema_privilege(r.oid, n.oid, 'USAGE'))
       AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
     ORDER BY 1, 2`,
    [Object.keys(DEFINER_FUNCTIONS)],
  );
  for (const f of definers.rows)
    if (!DEFINER_FUNCTIONS[f.role].includes(f.name))
      problems.push(
        `${f.role} can run ${f.name}, a SECURITY DEFINER function off its list (DEFINER_FUNCTIONS in tools/db/rls-rules.mjs).`,
      );

  // A foreign key between shops' tables pairs shop_id with shop_id: foreign keys skip RLS.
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

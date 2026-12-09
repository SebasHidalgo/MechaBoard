/** An account as Auth's sign-up writes it, token columns empty (Auth reads no null): local:account, the seed and the auth e2e; its id, when given. @param {import("pg").ClientBase} db @param {string} email @param {string} [name] @param {string} [id] */
export async function addAccount(db, email, name, id) {
  await db.query(
    `INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                             raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
                             email_change_token_new, email_change, email_change_token_current, phone_change,
                             phone_change_token, reauthentication_token)
     SELECT '00000000-0000-0000-0000-000000000000', coalesce($2::uuid, gen_random_uuid()), 'authenticated',
            'authenticated', lower($1::text), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(),
            '', '', '', '', '', '', '', ''
     WHERE NOT EXISTS (SELECT 1 FROM auth.users WHERE email = lower($1::text))`,
    [email, id ?? null],
  );
  await db.query(
    `INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
     SELECT u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
            'email', now(), now()
     FROM auth.users u WHERE u.email = lower($1::text)
     ON CONFLICT DO NOTHING`,
    [email],
  );
  if (name)
    await db.query(
      `INSERT INTO profiles (id, name, email)
       SELECT id, $2::text, email FROM auth.users WHERE email = lower($1::text)
       ON CONFLICT (id) DO NOTHING`,
      [email, name],
    );
}

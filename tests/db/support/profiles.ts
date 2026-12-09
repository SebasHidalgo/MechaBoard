import pg from "pg";

const db = new pg.Pool({
  connectionString: process.env.DIRECT_URL,
  max: 2,
  allowExitOnIdle: true,
});

// The Auth user a sign-in brings: Supabase makes it before the app ever sees the person.
export async function authUser(id: string, email: string | null = null) {
  await db.query(
    "INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
    [id, email],
  );
}

// A person who already exists, written as the database's owner: the app makes one only through app.create_profile.
export async function newProfile(
  id: string,
  name: string,
  roleForm: "masculine" | "feminine" | null = null,
  email: string | null = null,
) {
  await authUser(id, email);
  await db.query(
    "INSERT INTO profiles (id, name, role_form, email) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING",
    [id, name, roleForm, email],
  );
}

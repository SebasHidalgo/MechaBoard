import pg from "pg";

// A shop and its owner, written as the database's owner in one transaction; the owner is the trail's actor.
export async function shopWithOwner(
  ownerId: string,
  shop: { name: string; canton: string; phone: string },
) {
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.profile_id', $1, true)", [ownerId]);
    const { rows } = await db.query<{ id: string }>(
      "INSERT INTO shops (name, canton, phone, updated_at) VALUES ($1, $2, $3, now()) RETURNING id",
      [shop.name, shop.canton, shop.phone],
    );
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role, updated_at) VALUES ($1, $2, 'owner', now())",
      [rows[0].id, ownerId],
    );
    await db.query("COMMIT");
    return { id: rows[0].id };
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await db.end();
  }
}

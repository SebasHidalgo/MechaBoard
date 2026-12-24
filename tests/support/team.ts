import pg from "pg";
import { createAccount, named } from "./auth";
import { shopWithOwner } from "./shops";
import { mobile, stamp } from "./unique";

// A shop with its people, written as the database's owner: the screens are what is tested.
export type Person = { email: string; id: string; name: string };
export type Team = {
  shopId: string;
  owner: Person;
  admin: Person;
  reception: Person;
};

export function shopDb() {
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });

  async function person(tag: string, name: string): Promise<Person> {
    const email = `live-${tag}+${stamp()}@mechaboard.test`;
    await createAccount(email);
    await named(email, name);
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM auth.users WHERE email = lower($1)",
      [email],
    );
    return { email, id: rows[0].id, name };
  }

  /** A shop with its owner, an admin and a receptionist. */
  async function team(label: string): Promise<Team> {
    const owner = await person(`${label}-d`, `Dueña ${label}`);
    const admin = await person(`${label}-a`, `Admin ${label}`);
    const reception = await person(`${label}-r`, `Lucía ${label}`);
    const { id: shopId } = await shopWithOwner(owner.id, {
      name: `Taller Ñ ${label}`,
      canton: "103",
      phone: "2222-3333",
    });
    for (const [p, role] of [
      [admin, "admin"],
      [reception, "reception"],
    ] as const)
      await db.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
        [shopId, p.id, role],
      );
    return { shopId, owner, admin, reception };
  }

  /** One statement as someone of the shop (the trail's actor), with the settings the server gives it; the row's id. */
  async function written(
    by: Person,
    sql: string,
    params: unknown[],
    settings: Record<string, string> = {},
  ) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      for (const setting of Object.entries({
        "app.profile_id": by.id,
        ...settings,
      }))
        await client.query("SELECT set_config($1, $2, true)", setting);
      const { rows } = await client.query<{ id: string }>(sql, params);
      await client.query("COMMIT");
      return rows[0]?.id;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  const customer = (t: Team, name: string) =>
    written(
      t.owner,
      `INSERT INTO customers (shop_id, kind, name, phone)
       VALUES ($1, 'person', $2, $3) RETURNING id`,
      [t.shopId, name, `+506${mobile()}`],
    );
  const vehicle = (t: Team, customerId: string, plate: string) =>
    written(
      t.owner,
      `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
       VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
      [t.shopId, customerId, plate],
    );
  return { db, person, team, written, customer, vehicle };
}

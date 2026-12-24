import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { customerById } from "@/server/modules/customers/customers";
import { ANSWERED, receiveAsOwner, TO_CUSTOMER } from "../support/received";
import { mobile, plateOf } from "../support/unique";
import { teamShop } from "./support/team";

// «Sin aviso» until the first reception accepted with the notice (docs/f2.md, R14, F2-K).

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let shop: Awaited<ReturnType<typeof teamShop>>;
beforeAll(async () => {
  shop = await teamShop("aviso");
});
afterAll(async () => {
  await shop.cleanUp();
  await owner.end();
});

async function draft(customerId: string) {
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [shop.shopId, customerId, plateOf("AV")],
  );
  const { rows } = await owner.query(
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [shop.shopId, v.rows[0].id],
  );
  return rows[0].id as string;
}
const receive = (id: string) =>
  receiveAsOwner(owner, "id = $1", [id], {
    set: "damages = '[]'",
    returning: "number, accepted_at",
  });
const notice = async (id: string) =>
  (await customerById(shop.ctx.reception, id))!.notice;

describe("the customer's notice", () => {
  it("none before a reception is accepted, then the first accepted", async () => {
    const { rows } = await owner.query(
      "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Ana Ñ Aviso', $2, 'ana.aviso@example.com') RETURNING id",
      [shop.shopId, `+506${mobile()}`],
    );
    const id = rows[0].id as string;
    expect(await notice(id)).toBeNull();

    // In progress, then received and waiting for the customer: nobody accepted yet.
    const waiting = await draft(id);
    expect(await notice(id)).toBeNull();
    await owner.query(
      `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]' WHERE id = $1`,
      [waiting],
    );
    await owner.query(
      "UPDATE receptions SET status = 'received', accepted_via = 'link', terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.' WHERE id = $1",
      [waiting],
    );
    expect(await notice(id)).toBeNull();

    const first = await draft(id);
    const {
      rows: [r],
    } = await receive(first);
    const said = { id: first, number: r.number, acceptedAt: r.accepted_at };
    expect(await notice(id)).toEqual(said);
    await receive(await draft(id));
    expect(await notice(id)).toEqual(said);
  });
});

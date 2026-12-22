import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createCustomer,
  customerById,
  emailTwin,
} from "@/server/modules/customers/customers";
import type { Role } from "@/shared/permissions";
import { as, cleanUp, owner } from "./support/contexts";
import { teamShop } from "./support/team";
import { mobile, stamp } from "../support/unique";

// The same email on two customers (docs/f2.md, F2-J5): allowed, and said as it is typed; emails compare without case or surrounding spaces.

let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
beforeAll(async () => {
  shop = await teamShop("correos");
  other = await teamShop("correos otro");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await cleanUp();
});
const address = () => `pareja.${stamp()}@example.com`;
const customer = async (t: typeof shop, name: string, email: string) =>
  (
    await createCustomer(t.ctx.owner, {
      kind: "person",
      name,
      phone: mobile(),
      email,
    })
  ).id;
const sqlAs = (t: typeof shop, role: Role, email: string) =>
  as(
    "app_user",
    { person: t.ctx[role].profileId, shop: t.shopId },
    "SELECT customer, name FROM app.customer_email_twins($1, NULL)",
    [email],
  );

describe("an email another customer has", () => {
  it("is found however it is typed, and saved all the same, stored lowercase and trimmed", async () => {
    const email = address();
    const ana = await customer(shop, "Ana Ñ Pareja", email);
    expect(await emailTwin(shop.ctx.reception, email)).toEqual({
      existing: { id: ana, name: "Ana Ñ Pareja" },
      more: 0,
    });
    const typed = `  ${email.toUpperCase()} `;
    expect(await emailTwin(shop.ctx.admin, typed)).toMatchObject({
      existing: { id: ana },
    });
    const luis = await customer(shop, "Luis Ñ Pareja", typed);
    expect(await customerById(shop.ctx.owner, luis)).toMatchObject({
      contacts: { email },
    });
    // The first saved is named, the rest counted.
    await customer(shop, "Eva Ñ Pareja", email);
    expect(await emailTwin(shop.ctx.owner, email)).toEqual({
      existing: { id: ana, name: "Ana Ñ Pareja" },
      more: 2,
    });
  });

  it("is not the customer's own, a half-typed one, or an erased customer's", async () => {
    const email = address();
    const ana = await customer(shop, "Ana Ñ Sola", email);
    expect(await emailTwin(shop.ctx.owner, email, ana)).toBeNull();
    for (const typed of ["", "  ", "ana@", email.split("@")[0]])
      expect(await emailTwin(shop.ctx.owner, typed), typed).toBeNull();
    await as(
      "app_user",
      { person: shop.ctx.owner.profileId, shop: shop.shopId },
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [ana],
    );
    expect(await emailTwin(shop.ctx.owner, email)).toBeNull();
  });

  it("is never another shop's, nor a mechanic's to ask", async () => {
    const email = address();
    await customer(shop, "Ana Ñ Ajena", email);
    expect(await emailTwin(other.ctx.owner, email)).toBeNull();
    expect(await sqlAs(other, "owner", email)).toEqual([]);
    expect(await sqlAs(shop, "owner", `\t${email.toUpperCase()}\n`)).toEqual([
      { customer: expect.any(String), name: "Ana Ñ Ajena" },
    ]);
    await expect(emailTwin(shop.ctx.mechanic, email)).rejects.toThrow();
    expect(await sqlAs(shop, "mechanic", email)).toBe("MB030");
  });

  it("the database alone stores each one lowercase and trimmed, and its check covers every row", async () => {
    const email = address();
    const ana = await customer(shop, "Ana Ñ Guardada", email);
    for (const typed of [email.toUpperCase(), ` ${email}`, `${email}  `]) {
      const { rows } = await owner.query(
        "UPDATE customers SET email = $2 WHERE id = $1 RETURNING email",
        [ana, typed],
      );
      expect(rows, typed).toEqual([{ email }]);
    }
    const { rows } = await owner.query(
      "SELECT convalidated FROM pg_constraint WHERE conname = 'customers_email'",
    );
    expect(rows).toEqual([{ convalidated: true }]);
  });
});

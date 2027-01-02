import { createHash, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  AdminInvitationError,
  AdminOnlyError,
  CustomerEmailMissingError,
  CustomerErasedError,
  DuplicateCustomerError,
  DuplicatePlateError,
  InviteLimitError,
  LastOwnerError,
  NotMemberError,
  OrderMechanicError,
  RoleChangedError,
  ShopInvitationError,
  withShop,
} from "@/server/db";
import { CodeLimitError, mapDbError } from "@/server/db/errors";
import { TenantError } from "@/server/db/tenant";
import { InvitationError } from "@/server/modules/invitations/accept";
import { newProfile } from "./support/profiles";
import { shopWithOwner } from "../support/shops";
import { ANSWERED, RECEIVED, TO_CUSTOMER } from "../support/received";
import { ForbiddenError, type Role } from "@/shared/permissions";
import {
  account,
  admin,
  cleanUp,
  hash,
  shopInvitation,
} from "./support/contexts";
import { rollback } from "./support/rollback";
import { mobile, plateOf } from "../support/unique";
import { draftOf, receivedOrder } from "./support/orders";

// Each trigger refusal has its own SQLSTATE (class MB, docs/tenancy.md).

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }),
});
// As a member, on the app's own connection: the runtime role, which switches to app_user.
const member = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const app = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
afterAll(() => Promise.all([member.end(), app.$disconnect()]));
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
  await prisma.$disconnect();
});

async function newPerson(name: string) {
  const id = randomUUID();
  profiles.push(id);
  await newProfile(id, name);
  return id;
}

type Shop = {
  shopId: string;
  people: Record<Role, string>;
  memberships: Record<Role, string>;
};
async function shop(): Promise<Shop> {
  const people = {} as Record<Role, string>;
  const memberships = {} as Record<Role, string>;
  const ownerId = await newPerson("Ñ dueña códigos");
  const s = await shopWithOwner(ownerId, {
    name: "Taller Ñ Códigos",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  people.owner = ownerId;
  for (const role of ["admin", "reception", "mechanic"] as const) {
    people[role] = await newPerson(`Ñ ${role} códigos`);
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
      [s.id, people[role], role],
    );
  }
  const { rows } = await owner.query(
    "SELECT role, id FROM memberships WHERE shop_id = $1",
    [s.id],
  );
  for (const r of rows) memberships[r.role as Role] = r.id;
  return { shopId: s.id, people, memberships };
}

async function invitation(s: Shop, by: Role = "owner") {
  const {
    rows: [{ id }],
  } = await owner.query(
    `INSERT INTO invitations (shop_id, role, token_hash, invited_by, expires_at)
     VALUES ($1, 'mechanic', $2, $3, now() + interval '7 days') RETURNING id`,
    [s.shopId, randomUUID(), s.people[by]],
  );
  return id as string;
}

async function customer(s: Shop, phone = mobile()) {
  const { rows } = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Cliente Ñ', $2) RETURNING id",
    [s.shopId, phone],
  );
  return rows[0].id as string;
}

// `as` runs it as a member of the shop; `ctx`, in another context's role (the admin's, a person's).
type Statement = {
  sql: string;
  params: unknown[];
  as?: Role;
  ctx?: { role: string; person: string; aal?: string };
};
afterAll(cleanUp);
const mail = () => `codigos-${randomUUID()}@prueba.cr`;
// The day's and the hour's counts are the whole platform's: each limit's case starts from none.
const freshDay = () =>
  owner.query(
    "DELETE FROM shop_invitations WHERE created_at > now() - interval '24 hours'",
  );

// One statement, always rolled back: as app_user when `as` names a role, else as the owner.
async function raised(s: Shop, st: Statement) {
  const c = await (st.as || st.ctx ? member : owner).connect();
  try {
    await c.query("BEGIN");
    if (st.ctx) {
      await c.query(
        "SELECT set_config('app.profile_id', $1, true), set_config('app.aal', $2, true)",
        [st.ctx.person, st.ctx.aal ?? ""],
      );
      await c.query(`SET LOCAL ROLE ${st.ctx.role}`);
    } else if (st.as) {
      await c.query(
        "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
        [s.shopId, s.people[st.as]],
      );
      await c.query("SET LOCAL ROLE app_user");
    }
    await c.query(st.sql, st.params);
    return { code: "none", message: "" };
  } catch (e) {
    return {
      code: (e as { code?: string }).code,
      message: (e as Error).message,
    };
  } finally {
    await rollback(c);
  }
}

// The same statement through Prisma, as the app's code meets it; the error it throws, mapped.
async function mapped(s: Shop, st: Statement) {
  const rollback = new Error("rollback");
  const caught = await (st.as || st.ctx ? app : prisma)
    .$transaction(async (tx) => {
      if (st.ctx) {
        await tx.$executeRaw`SELECT set_config('app.profile_id', ${st.ctx.person}, true), set_config('app.aal', ${st.ctx.aal ?? ""}, true)`;
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${st.ctx.role}`);
      } else if (st.as) {
        await tx.$executeRaw`SELECT set_config('app.shop_id', ${s.shopId}, true), set_config('app.profile_id', ${s.people[st.as]}, true)`;
        await tx.$executeRaw`SET LOCAL ROLE app_user`;
      }
      await tx.$executeRawUnsafe(st.sql, ...st.params);
      throw rollback;
    })
    .catch((e: unknown) => e);
  expect(caught).not.toBe(rollback);
  return mapDbError(caught);
}

type Case = {
  code: string;
  raised: string;
  statement: (s: Shop) => Promise<Statement>;
  // What the app makes of it; null: an invariant the app never asks to break, so a bug.
  becomes: (abstract new (...a: never[]) => Error) | null;
  reason?: string;
};

const CASES: Case[] = [
  {
    code: "MB001",
    raised: "last_owner",
    statement: async (s) => ({
      sql: "DELETE FROM memberships WHERE id = $1",
      params: [s.memberships.owner],
      as: "owner",
    }),
    becomes: LastOwnerError,
  },
  {
    code: "MB002",
    raised: "self_raise",
    statement: async (s) => ({
      sql: "UPDATE memberships SET role = 'owner' WHERE id = $1",
      params: [s.memberships.admin],
      as: "admin",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB003",
    raised: "role_not_allowed",
    statement: async (s) => ({
      sql: "UPDATE memberships SET role = 'reception' WHERE id = $1",
      params: [s.memberships.mechanic],
      as: "reception",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB005",
    raised: "shop_edit_not_allowed",
    statement: async (s) => ({
      sql: "UPDATE shops SET name = 'Otro nombre' WHERE id = $1",
      params: [s.shopId],
      as: "mechanic",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB006",
    raised: "membership_immutable",
    statement: async (s) => ({
      sql: "UPDATE memberships SET profile_id = $2 WHERE id = $1",
      params: [s.memberships.mechanic, await newPerson("Ñ otra persona")],
    }),
    becomes: null,
  },
  {
    code: "MB007",
    raised: "invitation_immutable",
    statement: async (s) => ({
      sql: "UPDATE invitations SET role = 'reception' WHERE id = $1",
      params: [await invitation(s)],
    }),
    becomes: null,
  },
  {
    code: "MB008",
    raised: "invitation_unusable",
    // Accepting once the database's clock says it expired (revoked-and-accepted is a check now).
    statement: async (s) => {
      const id = (
        await owner.query(
          `INSERT INTO invitations (shop_id, role, token_hash, invited_by, created_at, expires_at)
           VALUES ($1, 'mechanic', $2, $3, now() - interval '8 days', now() - interval '1 day')
           RETURNING id`,
          [s.shopId, randomUUID(), s.people.owner],
        )
      ).rows[0].id;
      return {
        sql: "UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
        params: [id, s.people.mechanic],
      };
    },
    becomes: InvitationError,
    reason: "expired",
  },
  {
    code: "MB010",
    raised: "invitation_email_immutable",
    statement: async (s) => ({
      sql: "INSERT INTO invitation_emails (shop_id, invitation_id, status) VALUES ($1, $2, 'sent')",
      params: [s.shopId, await invitation(s)],
    }),
    becomes: null,
  },
  {
    code: "MB015",
    raised: "shop_invitation_unusable",
    // Used after the database's clock says it expired: every writer meets it.
    statement: async (s) => {
      const inv = await shopInvitation(await admin(), mail(), {
        createdAt: new Date(Date.now() - 20 * 86_400_000),
        expiresAt: new Date(Date.now() - 86_400_000),
      });
      return {
        sql: "UPDATE shop_invitations SET used_at = now(), used_by = $2, opened_shop_id = $3 WHERE id = $1",
        params: [inv.id, s.people.owner, s.shopId],
      };
    },
    becomes: ShopInvitationError,
    reason: "unusable",
  },
  {
    code: "MB016",
    raised: "shop_invitation_wrong_account",
    statement: async () => {
      const inv = await shopInvitation(await admin(), mail());
      const other = await account(mail(), { name: "Otra cuenta" });
      return {
        sql: "SELECT app.create_shop($1, 'Taller Ñ', '103', '2222-3333')",
        params: [inv.hash],
        ctx: { role: "app_self", person: other },
      };
    },
    becomes: ShopInvitationError,
    reason: "wrong_account",
  },
  {
    code: "MB017",
    raised: "shop_invitation_open",
    statement: async () => {
      await freshDay();
      const me = await admin();
      const email = mail();
      await shopInvitation(me, email);
      return {
        sql: "INSERT INTO shop_invitations (email, person_name, shop_name, token_hash) VALUES ($1, 'Ñ', 'Taller Ñ', $2)",
        params: [email, hash(randomUUID())],
        ctx: { role: "app_operator", person: me, aal: "aal2" },
      };
    },
    becomes: AdminInvitationError,
    reason: "open",
  },
  {
    code: "MB018",
    raised: "shop_invitation_daily_limit",
    statement: async () => {
      await freshDay();
      const me = await admin();
      for (let i = 0; i < 20; i++) await shopInvitation(me, mail());
      return {
        sql: "INSERT INTO shop_invitations (email, person_name, shop_name, token_hash) VALUES ($1, 'Ñ', 'Taller Ñ', $2)",
        params: [mail(), hash(randomUUID())],
        ctx: { role: "app_operator", person: me, aal: "aal2" },
      };
    },
    becomes: AdminInvitationError,
    reason: "daily_limit",
  },
  {
    code: "MB019",
    raised: "shop_invitation_email_limit",
    statement: async () => {
      await freshDay();
      const me = await admin();
      const inv = await shopInvitation(me, mail());
      for (let i = 0; i < 20; i++)
        await owner.query(
          "INSERT INTO shop_invitation_emails (invitation_id, token_hash) VALUES ($1, $2)",
          [inv.id, hash(randomUUID())],
        );
      return {
        sql: "INSERT INTO shop_invitation_emails (invitation_id, token_hash) VALUES ($1, $2)",
        params: [inv.id, hash(randomUUID())],
        ctx: { role: "app_operator", person: me, aal: "aal2" },
      };
    },
    becomes: AdminInvitationError,
    reason: "email_limit",
  },
  {
    code: "MB020",
    raised: "shop_invitation_immutable",
    // Revoked, or its address changed: the invitation changed meanwhile, for every writer.
    statement: async () => {
      const inv = await shopInvitation(await admin(), mail());
      return {
        sql: "UPDATE shop_invitations SET email = 'otra@prueba.cr' WHERE id = $1",
        params: [inv.id],
      };
    },
    becomes: AdminInvitationError,
    reason: "changed",
  },
  {
    code: "MB021",
    raised: "code_request_limit",
    statement: async () => {
      const email = createHash("sha256").update(randomUUID()).digest("hex");
      const ip = () => createHash("sha256").update(randomUUID()).digest("hex");
      for (let i = 0; i < 5; i++)
        await owner.query(
          "INSERT INTO code_requests (ip_hash, email_hash, created_at) VALUES ($1, $2, now() - make_interval(mins => $3))",
          [ip(), email, i + 2],
        );
      return {
        sql: "INSERT INTO code_requests (ip_hash, email_hash) VALUES ($1, $2)",
        params: [ip(), email],
        ctx: { role: "app_guest", person: randomUUID() },
      };
    },
    becomes: CodeLimitError,
  },
  {
    code: "MB026",
    raised: "code_request_too_soon",
    statement: async () => {
      const email = createHash("sha256").update(randomUUID()).digest("hex");
      const ip = () => createHash("sha256").update(randomUUID()).digest("hex");
      await owner.query(
        "INSERT INTO code_requests (ip_hash, email_hash) VALUES ($1, $2)",
        [ip(), email],
      );
      return {
        sql: "INSERT INTO code_requests (ip_hash, email_hash) VALUES ($1, $2)",
        params: [ip(), email],
        ctx: { role: "app_guest", person: randomUUID() },
      };
    },
    becomes: CodeLimitError,
  },
  {
    code: "MB022",
    raised: "invitation_open_limit",
    statement: async (s) => {
      await owner.query(
        `INSERT INTO invitations (shop_id, role, token_hash, invited_by, created_at, expires_at)
         SELECT $1, 'mechanic', md5(random()::text) || md5(random()::text), $2,
                now() - interval '2 hours', now() + interval '5 days'
         FROM generate_series(1, 30)`,
        [s.shopId, s.people.owner],
      );
      return {
        sql: "INSERT INTO invitations (shop_id, role, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3)",
        params: [s.shopId, randomUUID(), s.people.owner],
        as: "owner",
      };
    },
    becomes: InviteLimitError,
    reason: "open",
  },
  {
    code: "MB023",
    raised: "invitation_hourly_limit",
    statement: async (s) => {
      await owner.query(
        `INSERT INTO invitations (shop_id, role, token_hash, invited_by, revoked_at, revoked_by)
         SELECT $1, 'mechanic', md5(random()::text) || md5(random()::text), $2, now(), $2
         FROM generate_series(1, 20)`,
        [s.shopId, s.people.owner],
      );
      return {
        sql: "INSERT INTO invitations (shop_id, role, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3)",
        params: [s.shopId, randomUUID(), s.people.owner],
        as: "owner",
      };
    },
    becomes: InviteLimitError,
    reason: "hourly",
  },
  {
    code: "MB024",
    raised: "shop_invitation_kind",
    // The server asked first; only an account or a profile made meanwhile meets this.
    statement: async () => {
      await freshDay();
      return {
        sql: "INSERT INTO shop_invitations (email, kind, shop_name, token_hash) VALUES ($1, 'existing_account', 'Taller Ñ', $2)",
        params: [mail(), hash(randomUUID())],
        ctx: { role: "app_operator", person: await admin(), aal: "aal2" },
      };
    },
    becomes: AdminInvitationError,
    reason: "kind",
  },
  {
    code: "MB025",
    raised: "admin_only",
    statement: async (s) => ({
      sql: "INSERT INTO memberships (shop_id, profile_id, role, updated_at) VALUES ($1, $2, 'mechanic', now())",
      params: [s.shopId, await admin()],
    }),
    becomes: AdminOnlyError,
  },
  {
    code: "MB027",
    raised: "profile_not_allowed",
    // The server asks for a profile only on the way to an invitation it has checked.
    statement: async () => ({
      sql: "SELECT app.create_profile(NULL, 'Ñ Sin invitación', NULL)",
      params: [],
      ctx: { role: "app_self", person: await account(mail()) },
    }),
    becomes: null,
  },
  {
    code: "MB028",
    raised: "customer_erase_not_allowed",
    statement: async (s) => ({
      sql: "UPDATE customers SET erased_at = now() WHERE id = $1",
      params: [await customer(s)],
      as: "admin",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB029",
    raised: "customer_erased",
    statement: async (s) => {
      const id = await customer(s);
      await owner.query(
        "UPDATE customers SET erased_at = now() WHERE id = $1",
        [id],
      );
      return {
        sql: "UPDATE customers SET name = 'Vuelve Ñ' WHERE id = $1",
        params: [id],
        as: "reception",
      };
    },
    becomes: CustomerErasedError,
  },
  {
    code: "MB030",
    raised: "customer_contacts_not_allowed",
    statement: async (s) => ({
      sql: "SELECT * FROM app.customer_contacts($1::uuid[])",
      params: [[await customer(s)]],
      as: "mechanic",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB049",
    raised: "reception_estimate_own",
    // The server writes the estimated date only through setEstimate (F2-J3); a receipt with one, the database's owner's too, is refused.
    statement: async (s) => {
      const v = await owner.query(
        "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
        [s.shopId, await customer(s), plateOf("CO")],
      );
      const r = await owner.query(
        "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
        [s.shopId, v.rows[0].id],
      );
      await owner.query(
        `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]' WHERE id = $1`,
        [r.rows[0].id],
      );
      return {
        sql: `UPDATE receptions SET ${RECEIVED}, promised_at = now() + interval '1 day' WHERE id = $1`,
        params: [r.rows[0].id],
      };
    },
    becomes: ForbiddenError,
  },
  {
    code: "MB050",
    raised: "customer_email_missing",
    // The server asks for the email first (makeLink, receiveReception); only one removed meanwhile meets this (F2-J4's contract).
    statement: async (s) => {
      const v = await owner.query(
        "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
        [s.shopId, await customer(s), plateOf("CO")],
      );
      const r = await owner.query(
        "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
        [s.shopId, v.rows[0].id],
      );
      await owner.query(
        `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]' WHERE id = $1`,
        [r.rows[0].id],
      );
      return {
        sql: "UPDATE receptions SET status = 'received', accepted_via = 'link', terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.' WHERE id = $1",
        params: [r.rows[0].id],
        as: "reception",
      };
    },
    becomes: CustomerEmailMissingError,
  },
  {
    code: "MB061",
    raised: "vehicle_in_shop",
    // The server checks first, under the same locks (receiveReception).
    statement: async (s) => {
      const o = await receivedOrder(owner, s.shopId);
      const d = await draftOf(owner, s.shopId, { vehicle: o.vehicle });
      await owner.query(
        `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]' WHERE id = $1`,
        [d.reception],
      );
      return {
        sql: "UPDATE receptions SET status = 'received', accepted_by = 'Ana Ñ', terms_version = '1.1', notice_version = '1.1', terms_text = 'De acuerdo.' WHERE id = $1",
        params: [d.reception],
        as: "reception",
      };
    },
    becomes: ForbiddenError,
  },
  {
    code: "MB063",
    raised: "customer_in_shop",
    // The server checks first, holding the customer (eraseCustomer).
    statement: async (s) => ({
      sql: "UPDATE customers SET erased_at = now() WHERE id = $1",
      params: [(await receivedOrder(owner, s.shopId)).customer],
      as: "owner",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB064",
    raised: "order_mechanic_missing",
    statement: async (s) => ({
      sql: "INSERT INTO work_order_events (shop_id, order_id, to_mechanic_id, revision) VALUES ($1, $2, gen_random_uuid(), 1)",
      params: [s.shopId, (await receivedOrder(owner, s.shopId)).order],
      as: "reception",
    }),
    becomes: OrderMechanicError,
  },
];

describe("database refusals, by code", () => {
  it("lists every code once", () => {
    expect(new Set(CASES.map((c) => c.code)).size).toBe(CASES.length);
  });

  // An import that is not there reads as undefined, which would pass as "a bug".
  it("names, for each code, an error that exists or null", () => {
    expect(CASES.filter((c) => c.becomes === undefined)).toEqual([]);
  });

  it.each(CASES)(
    "$raised raises $code with its message unchanged",
    async (c) => {
      const s = await shop();
      const st = await c.statement(s);
      const { code, message } = await raised(s, st);
      expect(code).toBe(c.code);
      // The deployed code still reads the text until the merge.
      expect(message).toMatch(new RegExp(`^${c.raised}`));
    },
  );

  it.each(CASES)("mapDbError: $code becomes the app's error", async (c) => {
    const s = await shop();
    const st = await c.statement(s);
    const e = await mapped(s, st);
    if (c.becomes) {
      expect(e).toBeInstanceOf(c.becomes);
      if (c.reason) expect(e).toMatchObject({ reason: c.reason });
    } else {
      // A bug, not a refusal: it stays the database's error.
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).name).toBe("PrismaClientKnownRequestError");
    }
  });

  it("a membership that already exists is the invitation's already_member", async () => {
    const s = await shop();
    const e = await mapped(s, {
      sql: "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      params: [s.shopId, s.people.mechanic],
    });
    expect(e).toBeInstanceOf(InvitationError);
    expect(e).toMatchObject({ reason: "already_member" });
  });

  it("a membership whose shop is gone is the invitation's shop_gone", async () => {
    const s = await shop();
    const e = await mapped(s, {
      sql: "INSERT INTO memberships (shop_id, profile_id, role) VALUES (gen_random_uuid(), $1, 'mechanic')",
      params: [s.people.mechanic],
    });
    expect(e).toBeInstanceOf(InvitationError);
    expect(e).toMatchObject({ reason: "shop_gone" });
  });

  it("a repeated phone, identification or plate is the form's duplicate, with its field", async () => {
    const s = await shop();
    const phone = mobile();
    await customer(s, phone);
    await owner.query(
      "INSERT INTO customers (shop_id, kind, name, phone, id_type, id_number) VALUES ($1, 'person', 'Con cédula Ñ', $2, 'cedula_fisica', '109870654')",
      [s.shopId, mobile()],
    );
    const vehicleOf = await customer(s);
    await owner.query(
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, 'ÑRR123', 'automobile')",
      [s.shopId, vehicleOf],
    );
    const again = (sql: string, params: unknown[]) =>
      mapped(s, { sql, params, as: "reception" });
    const byPhone = await again(
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Otra Ñ', $2)",
      [s.shopId, phone],
    );
    const byId = await again(
      "INSERT INTO customers (shop_id, kind, name, phone, id_type, id_number) VALUES ($1, 'person', 'Otra Ñ', $2, 'cedula_fisica', '1-0987-0654')",
      [s.shopId, mobile()],
    );
    for (const [e, field] of [
      [byPhone, "phone"],
      [byId, "idNumber"],
    ] as const) {
      expect(e).toBeInstanceOf(DuplicateCustomerError);
      expect(e).toMatchObject({ field });
    }
    expect(
      await again(
        "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, 'ñrr-123', 'automobile')",
        [s.shopId, vehicleOf],
      ),
    ).toBeInstanceOf(DuplicatePlateError);
  });

  it("any other error passes through unchanged", () => {
    const plain = new Error("last_owner role_not_allowed");
    expect(mapDbError(plain)).toBe(plain);
    expect(mapDbError("text")).toBe("text");
    expect(mapDbError(null)).toBe(null);
  });

  it("withShop hands back the app's error, not Prisma's", async () => {
    const s = await shop();
    const ctx = {
      profileId: s.people.owner,
      shopId: s.shopId,
      role: "owner" as const,
    };
    await expect(
      withShop(ctx, (db, me) => db.membership.delete({ where: { id: me.id } })),
    ).rejects.toThrow(LastOwnerError);
  });
});

describe("a context that no longer holds", () => {
  it("a removed member is told they are no longer in the shop", async () => {
    const s = await shop();
    await owner.query("DELETE FROM memberships WHERE id = $1", [
      s.memberships.mechanic,
    ]);
    const run = withShop(
      { profileId: s.people.mechanic, shopId: s.shopId, role: "mechanic" },
      async () => null,
    );
    await expect(run).rejects.toThrow(NotMemberError);
    await expect(run).rejects.not.toThrow(TenantError);
  });

  it("a member whose role changed is told so", async () => {
    const s = await shop();
    const run = withShop(
      { profileId: s.people.mechanic, shopId: s.shopId, role: "admin" },
      async () => null,
    );
    await expect(run).rejects.toThrow(RoleChangedError);
    await expect(run).rejects.not.toThrow(TenantError);
  });

  it("a guard violation stays a TenantError: a bug, not the person's access", async () => {
    const s = await shop();
    await expect(
      withShop(
        { profileId: s.people.owner, shopId: s.shopId, role: "owner" },
        (db) =>
          db.shop.create({
            data: { name: "x", canton: "103", phone: "2222-3333" },
          }),
      ),
    ).rejects.toThrow(TenantError);
  });
});

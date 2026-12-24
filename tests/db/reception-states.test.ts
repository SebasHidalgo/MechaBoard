import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mobile, plateOf, testIp } from "../support/unique";
import { as, hash, owner } from "./support/contexts";
import { eraseCustomer } from "./support/erase";
import { sessionOn } from "./support/link-session";
import { teamShop } from "./support/team";

// What each state of a received reception allows (docs/f2.md, "What each state allows"): every refusing cell, asked of the server, then of the database alone.

vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  cacheLife: () => {},
}));

const { correctReception, receptionById, setEstimate, voidReception } =
  await import("@/server/modules/receptions/receptions");
const { acceptReceipt, addLinkEmail, linkPanel, makeLink, revokeLink } =
  await import("@/server/modules/receptions/links");
const { photoPlace } = await import("@/server/modules/receptions/photos");
const { crDay } = await import("@/lib/acceptance");

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
beforeAll(async () => {
  shop = await teamShop("Estados de la recepción");
});
afterAll(async () => {
  await owner.query("DELETE FROM link_tries");
  await shop.cleanUp();
});

type State = "received" | "pending" | "voided" | "erased" | "pending-erased";
const db = (settings?: Record<string, string>) => ({
  person: shop.ctx.owner.profileId,
  shop: shop.shopId,
  ...(settings && { settings }),
});
const run = async (sql: string, params: unknown[], settings?: object) => {
  const rows = await as("app_user", db({ ...settings }), sql, params);
  if (typeof rows === "string") throw new Error(`${sql}: ${rows}`);
  return rows;
};
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];
const TERMS =
  "terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente aceptó.'";

// One reception brought to a state, its customer's link made while it could be.
async function inState(state: State, { email = true } = {}) {
  const customer = (
    await owner.query(
      "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Ana Ñ Estados', $2, $3) RETURNING id",
      [shop.shopId, `+506${mobile()}`, email ? "ana.ñ@example.com" : null],
    )
  ).rows[0].id as string;
  const vehicle = (
    await owner.query(
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, customer, plateOf("SÑ")],
    )
  ).rows[0].id as string;
  const [{ id }] = (await run(
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [shop.shopId, vehicle],
  )) as { id: string }[];
  const pending = state.startsWith("pending");
  for (const step of [
    "step = 2",
    "reported = 'Frenos.', odometer_km = 45200, fuel = 2, damages = '[]', belongings = '[]', photos_none_reason = 'Llovía.', step = 7",
    `status = 'received', ${pending ? "accepted_via = 'link'" : "accepted_by = 'Ana Ñ Acepta'"}, ${TERMS}`,
  ])
    await run(`UPDATE receptions SET ${step} WHERE id = $1`, [id]);
  const token = randomBytes(32).toString("base64url");
  let link: string | null = null;
  let session: string | undefined;
  if (email) {
    const made = await run(
      "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3) RETURNING id",
      [shop.shopId, id, hash(token)],
    );
    link = made[0].id as string;
    session = await sessionOn(token);
  }
  if (state === "voided") {
    const done = await voidReception(shop.ctx.owner, id, {
      reason: "Se recibió dos veces.",
    });
    if (!done.ok) throw new Error(done.codes.join());
    // One begun after the voiding: the page says it is voided, and «Acepto» meets the state itself.
    if (email) session = await sessionOn(token);
  }
  if (state.endsWith("erased")) await eraseCustomer(shop.ctx.owner, customer);
  return { id, customer, token, link, session, was: await row(id) };
}
type Reception = Awaited<ReturnType<typeof inState>>;

const inDays = (n: number) => crDay(new Date(Date.now() + n * 86_400_000));
const codes = (a: { ok: boolean; codes?: string[] }) =>
  a.ok ? "ok" : a.codes!.join();
const sql = (
  statement: string,
  params: unknown[],
  settings?: Record<string, string>,
) =>
  as("app_user", db(settings), statement, params).then((r) =>
    typeof r === "string" ? r : r.length ? "ok" : "none",
  );

// Each action: as the server answers it, and as the database answers the write alone.
const ACTIONS = {
  correct: {
    server: async (r: Reception) =>
      codes(
        await correctReception(shop.ctx.owner, r.id, 3, {
          revision: String(r.was.revision),
          reported: "Ruido atrás.",
        }),
      ),
    database: (r: Reception) =>
      sql(
        "UPDATE receptions SET reported = 'Ruido atrás.' WHERE id = $1 RETURNING id",
        [r.id],
        { "app.correcting": "on" },
      ),
  },
  photo: {
    server: async (r: Reception) => {
      const a = await photoPlace(
        shop.ctx.owner,
        {
          receptionId: r.id,
          slot: "extra",
          zone: null,
          caption: "La llanta.",
          unmark: false,
        },
        randomUUID(),
      );
      return a.ok ? "ok" : a.problem;
    },
    database: (r: Reception) => {
      const folder = `${shop.shopId}/${r.id}/${randomUUID()}`;
      return sql(
        `INSERT INTO reception_photos (shop_id, id, reception_id, slot, caption, path, thumb_path, bytes, width, height)
         VALUES ($1, gen_random_uuid(), $2, 'extra', 'La llanta.', $3, $4, 1000, 1600, 1200) RETURNING id`,
        [shop.shopId, r.id, `${folder}/photo.jpg`, `${folder}/thumb.jpg`],
      );
    },
  },
  estimate: {
    server: async (r: Reception) =>
      codes(
        await setEstimate(shop.ctx.owner, r.id, {
          date: inDays(3),
          time: "10:00",
        }),
      ),
    database: (r: Reception) =>
      sql(
        "UPDATE receptions SET promised_at = now() + interval '3 days' WHERE id = $1 RETURNING id",
        [r.id],
        { "app.estimating": "on" },
      ),
  },
  void: {
    server: async (r: Reception) =>
      codes(
        await voidReception(shop.ctx.owner, r.id, { reason: "Por error." }),
      ),
    database: (r: Reception) =>
      sql(
        "UPDATE receptions SET status = 'voided', void_reason = 'Por error.' WHERE id = $1 RETURNING id",
        [r.id],
        { "app.correcting": "on" },
      ),
  },
  link: {
    server: async (r: Reception) => {
      const a = await makeLink(shop.ctx.owner, r.id);
      return a.ok ? "ok" : a.code;
    },
    database: (r: Reception) =>
      sql(
        "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3) RETURNING id",
        [shop.shopId, r.id, hash(randomUUID())],
      ),
  },
  accept: {
    server: async (r: Reception) =>
      await acceptReceipt(r.token, testIp(), r.session, "Ana Ñ", "x"),
    // Past the link's own functions, as the database's owner writing it.
    database: async (r: Reception) => {
      const c = await owner.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('app.accepting', 'on', true)");
        await c.query(
          "UPDATE receptions SET accepted_by = 'Ana Ñ' WHERE id = $1",
          [r.id],
        );
        return "ok";
      } catch (e) {
        return (e as { code: string }).code;
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
    },
  },
} satisfies Record<
  string,
  Record<"server" | "database", (r: Reception) => Promise<string | null>>
>;

// The refusing cells, as docs/f2.md's table: what the server says and the database's code.
const REFUSED: [State, keyof typeof ACTIONS, string | null, string][] = [
  ["received", "accept", "ya", "MB048"],
  ["voided", "correct", "recepcion.anulada", "MB036"],
  ["voided", "photo", "cerrada", "MB036"],
  ["voided", "estimate", "recepcion.anulada", "MB036"],
  ["voided", "void", "recepcion.anulada", "MB036"],
  ["voided", "link", "recepcion.anulada", "MB047"],
  ["voided", "accept", "anulada", "MB048"],
  ["erased", "correct", "cliente.borrado", "MB029"],
  ["erased", "photo", "borrado", "MB029"],
  ["erased", "estimate", "cliente.borrado", "MB029"],
  ["erased", "void", "cliente.borrado", "MB029"],
  ["erased", "link", "cliente.borrado", "MB029"],
  ["erased", "accept", null, "MB048"],
  ["pending-erased", "accept", null, "MB029"],
  ["pending-erased", "estimate", "cliente.borrado", "MB029"],
];

describe("what each state refuses", () => {
  it.each(REFUSED)(
    "%s: %s, by the server and the database; the reception stays as it was",
    async (state, action, said, code) => {
      const r = await inState(state);
      expect(await ACTIONS[action].server(r)).toBe(said);
      expect(await ACTIONS[action].database(r)).toBe(code);
      expect(await row(r.id)).toEqual(r.was);
    },
  );

  it.each(["erased", "pending-erased"] as const)(
    "%s: the page's «Poner fecha estimada» is closed, and says why only to who could (F2-K2)",
    async (state) => {
      const r = await inState(state);
      for (const role of ["owner", "admin", "reception"] as const)
        expect(await receptionById(shop.ctx[role], r.id)).toMatchObject({
          estimateClosed: "borrado",
        });
      expect(await receptionById(shop.ctx.mechanic, r.id)).toMatchObject({
        estimateClosed: "rol",
      });
    },
  );

  it("voided: «Guardar correo» for its link, which it no longer takes (F2-K2)", async () => {
    const r = await inState("voided", { email: false });
    expect(await addLinkEmail(shop.ctx.owner, r.id, "ana@example.com")).toEqual(
      { ok: false, code: "recepcion.anulada" },
    );
    const { rows } = await owner.query(
      "SELECT email FROM customers WHERE id = $1",
      [r.customer],
    );
    expect(rows).toEqual([{ email: null }]);
  });

  it("erased: «Guardar correo», by the server and the database, and its link has ended already", async () => {
    const r = await inState("erased", { email: false });
    expect(await addLinkEmail(shop.ctx.owner, r.id, "ana@example.com")).toEqual(
      { ok: false, code: "cliente.borrado" },
    );
    expect(
      await sql(
        "UPDATE customers SET email = 'ana@example.com' WHERE id = $1 RETURNING id",
        [r.customer],
      ),
    ).toBe("MB029");
    const linked = await inState("erased");
    expect(await revokeLink(shop.ctx.owner, linked.id, linked.link!)).toBe(
      false,
    );
  });
});

describe("what each state allows", () => {
  it.each(["received", "pending"] as const)(
    "%s: corrected, a photo added, its date set, its link made and voided",
    async (state) => {
      for (const action of [
        "correct",
        "photo",
        "estimate",
        "link",
        "void",
      ] as const)
        expect(await ACTIONS[action].server(await inState(state)), action).toBe(
          "ok",
        );
    },
  );

  it("voided: the customer's link still opens to say so, and the shop may still revoke it", async () => {
    const r = await inState("voided");
    expect((await linkPanel(shop.ctx.reception, r.id))!.closed).toBe("anulada");
    expect(await revokeLink(shop.ctx.reception, r.id, r.link!)).toBe(true);
  });
});

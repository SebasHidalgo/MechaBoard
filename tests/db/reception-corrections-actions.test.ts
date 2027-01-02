import pg from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { flashOf } from "@/lib/flash";
import type { Role } from "@/shared/permissions";
import { eraseCustomer } from "./support/erase";
import { draftOf } from "./support/orders";
import { teamShop } from "./support/team";
import { markedBefore } from "../support/marked-before";
import { mobile, plateOf } from "../support/unique";
import { delivered } from "../support/delivered";

// Correcting and voiding a received reception (F2-H2, R12): the actions and the module, called directly; each rule the pages show, the server holds.

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  scripts: true,
  jar: new Map<string, string>(),
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  requireShopSession: async () => fake.session,
  currentUser: async () => fake.session && { id: fake.session.ctx.profileId },
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(fake.scripts ? { "next-action": "test" } : {}),
  cookies: async () => ({
    get: (name: string) =>
      fake.jar.has(name) ? { name, value: fake.jar.get(name) } : undefined,
    set: (name: string, value: string) => fake.jar.set(name, value),
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  cacheLife: () => {},
}));

const { correctReceptionAction, voidReceptionAction } =
  await import("@/app/(app)/app/recepciones/actions");
const { createCustomer, customerTrail } =
  await import("@/server/modules/customers/customers");
const { createVehicle, vehicleTrail } =
  await import("@/server/modules/customers/vehicles");
const { listMembershipEvents } = await import("@/server/modules/shops/members");
const { draftById, receptionById, receiveReception, startReception, saveStep } =
  await import("@/server/modules/receptions/receptions");
const { carriedAnswer } = await import("@/server/actions/carry");
const { SAVED_ELSEWHERE } = await import("@/server/modules/shops/messages");
const { newFormToken } = await import("@/server/actions/once");
const { crDay } = await import("@/lib/acceptance");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

const as = (role: Role, s = shop) => {
  fake.session = { ctx: s.ctx[role] };
};
const form = (fields: Record<string, string>, s = shop) => {
  const f = new FormData();
  f.set("shopId", s.shopId);
  f.set("formToken", newFormToken());
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];

// A reception received today by reception, through the module as the counter does.
async function received(s = shop) {
  const ctx = s.ctx.reception;
  const customer = (
    await createCustomer(s.ctx.owner, {
      kind: "person",
      name: "Ana Ñ Corrige",
      phone: mobile(),
    })
  ).id;
  const vehicle = (
    await createVehicle(s.ctx.owner, {
      customerId: customer,
      plate: plateOf("CÑ"),
      noPlate: false,
      type: "automobile",
      makeId: null,
      makeOther: null,
      modelId: null,
      modelOther: null,
      year: null,
      color: null,
      vin: null,
      fuel: null,
      engine: null,
    })
  ).id;
  const { id } = await startReception(ctx, vehicle);
  const rev = async () => String((await row(id)).revision);
  await saveStep(ctx, id, 2, { revision: await rev() });
  await saveStep(ctx, id, 3, { revision: await rev(), reported: "Frenos." });
  await saveStep(ctx, id, 4, {
    revision: await rev(),
    odometer: "84500",
    fuel: "2",
  });
  await saveStep(ctx, id, 5, {
    revision: await rev(),
    drawing: "car",
    noDamage: "1",
  });
  await saveStep(ctx, id, 6, { revision: await rev(), nothingLeft: "1" });
  await saveStep(ctx, id, 7, {
    revision: await rev(),
    photosNone: "1",
    photosNoneReason: "Sin cámara.",
  });
  const { rows } = await owner.query(
    "SELECT name, phone FROM shops WHERE id = $1",
    [s.shopId],
  );
  const { reviewedOf, shopTerms, draftById } =
    await import("@/server/modules/receptions/receptions");
  const d = await draftById(ctx, id);
  const answer = await receiveReception(ctx, id, {
    via: "counter",
    agreed: d ? reviewedOf(d, shopTerms(rows[0])) : "",
    acceptedBy: "Ana Ñ Acepta",
  });
  if (!answer.ok) throw new Error(answer.codes.join());
  return {
    id,
    customer,
    vehicle,
    revision: (await row(id)).revision as number,
  };
}
// Received yesterday, Costa Rica's day before today, as only the database's owner can set it.
async function receivedYesterday(id: string) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
    await c.query(
      "UPDATE receptions SET received_at = received_at - interval '1 day' WHERE id = $1",
      [id],
    );
    await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
const correct = (
  r: { id: string; revision: number },
  step: number,
  fields: Record<string, string>,
  s = shop,
) =>
  correctReceptionAction(
    form(
      {
        receptionId: r.id,
        step: String(step),
        revision: String(r.revision),
        ...fields,
      },
      s,
    ),
  ).catch((e: unknown) => e);
const voiding = (id: string, reason: string, s = shop) =>
  voidReceptionAction(form({ receptionId: id, reason }, s)).catch(
    (e: unknown) => e,
  );

beforeAll(async () => {
  shop = await teamShop("Corregir recepción");
  other = await teamShop("Corregir recepción vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.scripts = true;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("correcting (F2-H2, R12)", () => {
  it("each part, by reception the same day: lands on the reception's page, the correction listed with who and from what to what", async () => {
    const r = await received();
    as("reception");
    expect(landing(await correct(r, 3, { reported: "Frenos y ruido." }))).toBe(
      `/app/recepciones/${r.id}?aviso=recepcion-corregida`,
    );
    const seen = await receptionById(shop.ctx.reception, r.id);
    expect(seen).toMatchObject({
      reported: "Frenos y ruido.",
      correctionClosed: null,
      canVoid: false,
      voided: null,
    });
    expect(seen!.corrections).toEqual([
      expect.objectContaining({
        part: "reported",
        before: { reported: "Frenos." },
        after: { reported: "Frenos y ruido." },
        by: expect.any(String),
      }),
    ]);
  });

  it("who brought it: the phone for the roles that see contacts, never for a mechanic", async () => {
    const r = await received();
    as("admin");
    await correct(r, 2, {
      broughtBy: "1",
      broughtByName: "Beto Ñ Trae",
      broughtByPhone: "8888-1234",
    });
    const forAdmin = await receptionById(shop.ctx.admin, r.id);
    expect(forAdmin!.corrections[0]).toMatchObject({
      part: "brought_by",
      phones: { before: null, after: "+50688881234" },
    });
    const forMechanic = await receptionById(shop.ctx.mechanic, r.id);
    expect(forMechanic!.corrections[0]).toMatchObject({
      part: "brought_by",
      phones: null,
      after: { name: "Beto Ñ Trae" },
    });
    expect(forMechanic).toMatchObject({
      correctionClosed: "rol",
      canVoid: false,
    });
  });

  it("the estimated date is no longer a part (F2-J3): a correction of step 8 is refused, and nothing is written", async () => {
    const r = await received();
    as("owner");
    const day = crDay(new Date(Date.now() + 3 * 86_400_000));
    expect(await correct(r, 8, { date: day, time: "16:30" })).toMatchObject({
      ok: false,
    });
    expect(await row(r.id)).toMatchObject({
      promised_at: null,
      revision: r.revision,
    });
  });

  it("reception's day over: refused, said on the reception's page; the owner and the admin still correct", async () => {
    const r = await received();
    await receivedYesterday(r.id);
    as("reception");
    expect(landing(await correct(r, 3, { reported: "Tarde." }))).toBe(
      `/app/recepciones/${r.id}?aviso=correccion-plazo`,
    );
    expect(await receptionById(shop.ctx.reception, r.id)).toMatchObject({
      correctionClosed: "plazo",
    });
    as("admin");
    expect(landing(await correct(r, 3, { reported: "Admin." }))).toBe(
      `/app/recepciones/${r.id}?aviso=recepcion-corregida`,
    );
  });

  it("two people at once: the second, from a page left behind, is refused, its form told to compare (F2-K2)", async () => {
    const r = await received();
    as("owner");
    await correct(r, 3, { base_reported: "Frenos.", reported: "Primero." });
    as("admin");
    const second = { base_reported: "Frenos.", reported: "Segundo." };
    expect(await correct(r, 3, second)).toMatchObject({
      ok: false,
      error: SAVED_ELSEWHERE,
      rowChanged: true,
      tone: "warning",
      values: { reported: "Segundo." },
    });
    // Forged, without saying what its page showed: refused the same.
    expect(await correct(r, 3, { reported: "Segundo." })).toMatchObject({
      ok: false,
      rowChanged: true,
    });
    expect((await row(r.id)).reported).toBe("Primero.");
  });

  it("another part corrected meanwhile is no conflict: this one is saved over the newer revision, the other kept (F2-K2)", async () => {
    const r = await received();
    as("owner");
    await correct(r, 6, {
      base_belongings: "[]",
      base_belongingsNote: "",
      nothingLeft: "1",
      belongingsNote: "Deja las placas viejas.",
    });
    as("admin");
    expect(
      landing(
        await correct(r, 3, { base_reported: "Frenos.", reported: "Bujías." }),
      ),
    ).toBe(`/app/recepciones/${r.id}?aviso=recepcion-corregida`);
    expect(await row(r.id)).toMatchObject({
      reported: "Bujías.",
      belongings_note: "Deja las placas viejas.",
    });
  });

  it("a mechanic and another shop's member are refused; nothing is written", async () => {
    const r = await received();
    as("mechanic");
    expect(await correct(r, 3, { reported: "Mecánico." })).toMatchObject({
      ok: false,
      error: "Su rol no permite esta acción.",
    });
    as("owner", other);
    expect(await correct(r, 3, { reported: "Ajeno." }, other)).toMatchObject({
      ok: false,
      error: "Esa recepción no está en el taller.",
    });
    expect((await row(r.id)).reported).toBe("Frenos.");
  });

  it("a save that changes nothing is said, and writes nothing: no line, no new revision", async () => {
    const r = await received();
    as("reception");
    const same = {
      ok: false,
      error: "No hay nada que corregir: es lo mismo que ya está anotado.",
    };
    expect(await correct(r, 3, { reported: "Frenos." })).toMatchObject(same);
    expect((await row(r.id)).revision).toBe(r.revision);
    expect((await receptionById(shop.ctx.owner, r.id))!.corrections).toEqual(
      [],
    );
    const beto = {
      broughtBy: "1",
      broughtByName: "Beto Ñ",
      broughtByPhone: "8888-1234",
    };
    expect(landing(await correct(r, 2, beto))).toBe(
      `/app/recepciones/${r.id}?aviso=recepcion-corregida`,
    );
    const now = { id: r.id, revision: (await row(r.id)).revision as number };
    expect(await correct(now, 2, beto)).toMatchObject(same);
    expect(
      landing(await correct(now, 2, { ...beto, broughtByPhone: "8888-4321" })),
    ).toBe(`/app/recepciones/${r.id}?aviso=recepcion-corregida`);
  });

  it("a correction of a page left behind is told of the other one, even with a damage of before that went", async () => {
    const r = await received();
    await markedBefore(owner, r.id, [{ zone: "windshield", kind: "other" }]);
    as("reception");
    expect(landing(await correct(r, 5, { "kind_hood-dent": "1" }))).toContain(
      "aviso=recepcion-corregida",
    );
    expect(
      await correct(r, 5, {
        "kind_windshield-other": "1",
        "kind_hood-rust": "1",
      }),
    ).toMatchObject({ ok: false, rowChanged: true });
  });

  // DANOS3: marks of before are read as `kinds`, on their parts, whatever those offer now.
  it("the marks of a reception of before stay through a correction that adds another, and saved as they are they are no correction", async () => {
    const r = await received();
    const old = [
      { zone: "front", kind: "other", note: "Placa doblada" },
      { zone: "left_front_door", kind: "broken" },
    ] as const;
    await markedBefore(owner, r.id, [...old]);
    as("reception");
    const same = {
      "kind_front-other": "1",
      note_front: "Placa doblada",
      "kind_left_front_door-broken": "1",
    };
    expect(await correct(r, 5, same)).toMatchObject({
      ok: false,
      error: "No hay nada que corregir: es lo mismo que ya está anotado.",
    });
    expect((await row(r.id)).damages).toEqual(old);
    expect(
      await correct(r, 5, { ...same, "kind_roof-other": "1" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { kind_roof: expect.any(String) },
    });
    expect(
      landing(
        await correct(r, 5, { ...same, "kind_left_front_door-rust": "1" }),
      ),
    ).toBe(`/app/recepciones/${r.id}?aviso=recepcion-corregida`);
    expect((await row(r.id)).damages).toEqual([
      { zone: "front", kinds: ["other"], note: "Placa doblada" },
      { zone: "left_front_door", kinds: ["rust", "broken"] },
    ]);
    const now = await receptionById(shop.ctx.owner, r.id);
    expect(now?.damages).toEqual([
      { zone: "front", kinds: ["other"], note: "Placa doblada" },
      { zone: "left_front_door", kinds: ["rust", "broken"] },
    ]);
  });

  it("its customer erased: nothing is corrected, and the page says why (R16)", async () => {
    const r = await received();
    await eraseCustomer(shop.ctx.owner, r.customer);
    expect(await receptionById(shop.ctx.owner, r.id)).toMatchObject({
      correctionClosed: "borrado",
      voidClosed: "borrado",
      canVoid: false,
      erased: true,
    });
    as("owner");
    expect(landing(await correct(r, 3, { reported: "Borrado." }))).toBe(
      `/app/recepciones/${r.id}?aviso=correccion-borrado`,
    );
  });

  it("without scripts, a field's problem comes back to the correction's page, carried", async () => {
    const r = await received();
    as("owner");
    fake.scripts = false;
    const to = landing(
      await correct(r, 2, {
        broughtBy: "1",
        broughtByName: "Beto",
        broughtByPhone: "12",
      }),
    );
    expect(to).toMatch(
      new RegExp(
        `^/app/recepciones/${r.id}/corregir\\?paso=2&respuesta=[\\w-]+$`,
      ),
    );
    expect(
      await carriedAnswer({
        respuesta: new URL(to, "http://x").searchParams.get("respuesta")!,
      }),
    ).toMatchObject({ fieldErrors: { broughtByPhone: expect.any(String) } });
  });
});

describe("a reception received before steps 3, 4 and 6 were required (F2-H3)", () => {
  it("keeps them empty; a correction of another part goes, and one of the reading asks for the whole of it", async () => {
    const r = await received();
    // As received before: no report, no reading, no belongings.
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER USER");
      await c.query(
        "UPDATE receptions SET reported = NULL, odometer_km = NULL, fuel = NULL, belongings = NULL WHERE id = $1",
        [r.id],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER USER");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    const old = { ...r, revision: (await row(r.id)).revision as number };
    expect(await receptionById(shop.ctx.owner, r.id)).toMatchObject({
      reported: null,
      odometerKm: null,
      odometerUnreadable: false,
      fuel: null,
      fuelUnreadable: false,
      belongings: null,
    });
    as("owner");
    expect(await correct(old, 4, { fuel: "3" })).toMatchObject({
      ok: false,
      fieldErrors: {
        odometer:
          "Escriba el kilometraje, o marque «No se puede leer el kilometraje».",
      },
    });
    expect(
      landing(
        await correct(old, 2, {
          broughtBy: "1",
          broughtByName: "Beto Ñ Trae",
          broughtByPhone: "8888-1234",
        }),
      ),
    ).toBe(`/app/recepciones/${r.id}?aviso=recepcion-corregida`);
    expect(await row(r.id)).toMatchObject({
      reported: null,
      odometer_km: null,
      fuel: null,
      belongings: null,
    });
  });
});

describe("voiding (F2-H2, R12)", () => {
  it("the owner and the admin, with a reason; the page says who, when and why; the trails say who, never why", async () => {
    const r = await received();
    as("admin");
    expect(await voiding(r.id, "   ")).toMatchObject({
      ok: false,
      fieldErrors: { reason: "Escriba por qué la anula." },
    });
    expect(await voiding(r.id, "x".repeat(301))).toMatchObject({
      ok: false,
      fieldErrors: { reason: "Escriba 300 caracteres o menos." },
    });
    expect(landing(await voiding(r.id, " Se recibió dos veces. "))).toBe(
      `/app/recepciones/${r.id}?aviso=recepcion-anulada`,
    );
    const seen = await receptionById(shop.ctx.mechanic, r.id);
    expect(seen).toMatchObject({
      correctionClosed: "anulada",
      canVoid: false,
      voided: { reason: "Se recibió dos veces.", by: expect.any(String) },
    });
    expect(landing(await voiding(r.id, "Otra vez."))).toBe(
      `/app/recepciones/${r.id}?aviso=recepcion-ya-anulada`,
    );
    as("owner");
    expect(landing(await correct(r, 3, { reported: "Después." }))).toBe(
      `/app/recepciones/${r.id}?aviso=correccion-anulada`,
    );
    const record = await listMembershipEvents(shop.ctx.owner, { size: 50 });
    const line = record.events.find(
      (e) => e.action === "reception.voided" && e.reception?.id === r.id,
    );
    expect(line).toMatchObject({ actorName: expect.any(String) });
    expect(JSON.stringify(record)).not.toContain("dos veces");
  });

  it("each history keeps its own lines before and after a correction and a voiding; the received one says «Anulada» (F2-H3)", async () => {
    const r = await received();
    const lines = async () => ({
      customer: (await customerTrail(shop.ctx.owner, r.customer)).events,
      vehicle: (await vehicleTrail(shop.ctx.owner, r.vehicle)).events,
    });
    const actions = (es: { action: string }[]) => es.map((e) => e.action);
    const before = await lines();
    expect(actions(before.customer)).toEqual([
      "reception.received",
      "vehicle.created",
      "customer.created",
    ]);
    expect(actions(before.vehicle)).toEqual([
      "reception.received",
      "vehicle.created",
    ]);
    expect(before.customer[0]).toMatchObject({
      reception: { id: r.id, status: "received" },
    });
    as("owner");
    expect(landing(await correct(r, 3, { reported: "Frenos y ruido." }))).toBe(
      `/app/recepciones/${r.id}?aviso=recepcion-corregida`,
    );
    expect(landing(await voiding(r.id, "Se recibió dos veces."))).toBe(
      `/app/recepciones/${r.id}?aviso=recepcion-anulada`,
    );
    const after = await lines();
    expect(actions(after.customer)).toEqual(actions(before.customer));
    expect(actions(after.vehicle)).toEqual(actions(before.vehicle));
    for (const es of [after.customer, after.vehicle])
      expect(es[0]).toMatchObject({
        reception: { id: r.id, status: "voided" },
      });
    // Who corrected and who voided, in the shop's record: never what or why.
    const record = (await listMembershipEvents(shop.ctx.owner, { size: 50 }))
      .events;
    const mine = record.filter((e) => e.reception?.id === r.id);
    expect(mine.map((e) => e.action)).toEqual([
      "reception.voided",
      "reception.corrected",
    ]);
    expect(mine[1]).toMatchObject({
      detail: "reported",
      actorName: expect.any(String),
      vehicle: { id: r.vehicle, plate: expect.any(String) },
      reception: { id: r.id, number: expect.any(Number) },
    });
    expect(JSON.stringify(mine)).not.toMatch(/ruido|dos veces/);
    // An administrator reads the reception's page, not the owner's record.
    await expect(
      listMembershipEvents(shop.ctx.admin, { size: 50 }),
    ).rejects.toThrow();
  });

  it("leaves where it was counted: the vehicle's last visit is no longer it", async () => {
    const r = await received();
    const ctx = shop.ctx.reception;
    // Written as the database's owner: the app starts none while the vehicle is in the shop (docs/f3.md, R7).
    const { reception: id } = await draftOf(owner, shop.shopId, {
      vehicle: r.vehicle,
    });
    expect((await draftById(ctx, id))!.lastVisit).toMatchObject({
      reported: "Frenos.",
    });
    as("owner");
    await voiding(r.id, "Se recibió por error.");
    expect((await draftById(ctx, id))!.lastVisit).toBeNull();
  });

  it("its customer erased: refused, no new reason is written, and lands on its page, said (R16, F2-H3)", async () => {
    const r = await received();
    // The «Anular» page was open when the customer was erased, from another screen.
    await eraseCustomer(shop.ctx.owner, r.customer);
    as("owner");
    expect(landing(await voiding(r.id, "Se recibió por error."))).toBe(
      `/app/recepciones/${r.id}?aviso=anulacion-borrado`,
    );
    expect(flashOf("anulacion-borrado")).toEqual({
      variant: "warning",
      text: "Los datos del cliente de esta recepción se borraron: ya no se anula.",
    });
    expect(await row(r.id)).toMatchObject({
      status: "received",
      void_reason: null,
    });
    // An empty reason is no different: the erasure is said first.
    expect(landing(await voiding(r.id, " "))).toBe(
      `/app/recepciones/${r.id}?aviso=anulacion-borrado`,
    );
  });

  it("an erasure landing between the server's read and its write: the database refuses (MB029), and the page says the same (F2-H3's second PR)", async () => {
    const r = await received();
    const lock = await owner.connect();
    try {
      await lock.query("BEGIN");
      // The row held: the voiding reads it, then waits at its write while the erasure commits.
      await lock.query("SELECT 1 FROM receptions WHERE id = $1 FOR UPDATE", [
        r.id,
      ]);
      const { rows } = await lock.query("SELECT pg_backend_pid() AS pid");
      as("owner");
      const pending = voiding(r.id, "Se recibió por error.");
      await expect
        .poll(async () => {
          const { rows: waiting } = await owner.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))",
            [rows[0].pid],
          );
          return waiting[0].n;
        })
        .toBe(1);
      await delivered({ customer: r.customer });
      await lock.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
        r.customer,
      ]);
      await lock.query("COMMIT");
      expect(landing(await pending)).toBe(
        `/app/recepciones/${r.id}?aviso=anulacion-borrado`,
      );
    } finally {
      lock.release();
    }
    expect(await row(r.id)).toMatchObject({
      status: "received",
      void_reason: null,
    });
  });

  it("reception and a mechanic are refused", async () => {
    const r = await received();
    for (const role of ["reception", "mechanic"] as const) {
      as(role);
      expect(await voiding(r.id, "No.")).toMatchObject({
        ok: false,
        error: "Su rol no permite esta acción.",
      });
    }
    expect((await row(r.id)).status).toBe("received");
  });
});

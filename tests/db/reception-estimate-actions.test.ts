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
import type { Role } from "@/shared/permissions";
import { eraseCustomer } from "./support/erase";
import { teamShop } from "./support/team";
import { mobile, plateOf } from "../support/unique";

// «Poner fecha estimada» on a received reception's page (F2-J3): the action and the module, called directly; each rule the page shows, the server holds.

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

const { setEstimateAction, voidReceptionAction } =
  await import("@/app/(app)/app/recepciones/actions");
const { createCustomer } = await import("@/server/modules/customers/customers");
const { createVehicle } = await import("@/server/modules/customers/vehicles");
const { listMembershipEvents } = await import("@/server/modules/shops/members");
const {
  draftById,
  receiveReception,
  receptionById,
  reviewedOf,
  saveStep,
  shopTerms,
  startReception,
} = await import("@/server/modules/receptions/receptions");
const { carriedAnswer } = await import("@/server/actions/carry");
const { SAVED_ELSEWHERE } = await import("@/server/modules/shops/messages");
const { newFormToken } = await import("@/server/actions/once");
const { crDay, estimateFields, lastEstimateDay } =
  await import("@/lib/acceptance");
const { addDays, dayLong } = await import("@/lib/calendar");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

const as = (role: Role, s = shop) => {
  fake.session = { ctx: s.ctx[role] };
};
const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];
const inDays = (n: number) => crDay(new Date(Date.now() + n * 86_400_000));
const moment = (day: string, time: string) =>
  new Date(`${day}T${time}:00-06:00`);

// A reception received today by reception, at the counter or for the customer to accept through the link.
async function received(via: "counter" | "link" = "counter") {
  const ctx = shop.ctx.reception;
  const customer = (
    await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ana Ñ Estima",
      phone: mobile(),
    })
  ).id;
  const vehicle = (
    await createVehicle(shop.ctx.owner, {
      customerId: customer,
      plate: plateOf("FÑ"),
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
    [shop.shopId],
  );
  const d = await draftById(ctx, id);
  const answer = await receiveReception(
    ctx,
    id,
    via === "link"
      ? { via, email: "ana.fecha@example.com" }
      : {
          via,
          agreed: d ? reviewedOf(d, shopTerms(rows[0])) : "",
          acceptedBy: "Ana Ñ Acepta",
        },
  );
  if (!answer.ok) throw new Error(answer.codes.join());
  return { id, customer };
}

// From a form opened now: it names the date it showed.
const estimate = async (
  id: string,
  fields: Record<string, string>,
  s: Team = shop,
) => {
  const { date, time } = estimateFields((await row(id))?.promised_at ?? null);
  const f = new FormData();
  f.set("base_date", date);
  f.set("base_time", time);
  f.set("shopId", s.shopId);
  f.set("formToken", newFormToken());
  f.set("receptionId", id);
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return setEstimateAction(f).catch((e: unknown) => e);
};

beforeAll(async () => {
  shop = await teamShop("Fecha estimada");
  other = await teamShop("Fecha estimada vecino");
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

describe("the estimated date (F2-J3)", () => {
  it("set by someone else since the page showed it: refused, its form told to compare; a correction meanwhile is no conflict (F2-K2)", async () => {
    const r = await received();
    as("reception");
    const day = (n: number) => crDay(new Date(Date.now() + n * 86_400_000));
    const page = { base_date: "", base_time: "" };
    expect(
      landing(await estimate(r.id, { ...page, date: day(3), time: "10:00" })),
    ).toBe(`/app/recepciones/${r.id}?aviso=fecha-estimada`);
    const set = await row(r.id);
    as("admin");
    const late = { ...page, date: day(4), time: "11:00" };
    expect(await estimate(r.id, late)).toMatchObject({
      ok: false,
      error: SAVED_ELSEWHERE,
      rowChanged: true,
      tone: "warning",
      values: { date: day(4), time: "11:00" },
    });
    // Forged, without saying the date its page showed.
    expect(
      await estimate(r.id, { ...late, base_date: "", base_time: "" }),
    ).toMatchObject({ ok: false, rowChanged: true });
    expect((await row(r.id)).promised_at).toEqual(set.promised_at);
    await owner.query(
      "UPDATE receptions SET revision = revision + 1 WHERE id = $1",
      [r.id],
    );
    expect(
      landing(
        await estimate(r.id, {
          base_date: day(3),
          base_time: "10:00",
          date: day(4),
          time: "11:00",
        }),
      ),
    ).toBe(`/app/recepciones/${r.id}?aviso=fecha-estimada`);
  });

  it("is set by the roles that receive, on any day, and changed: each time a line with who and when, newest first; the record says who, never the date", async () => {
    const r = await received();
    expect(await row(r.id)).toMatchObject({ promised_at: null });
    expect(await receptionById(shop.ctx.reception, r.id)).toMatchObject({
      promisedAt: null,
      estimates: [],
      estimateClosed: null,
    });
    // Received yesterday: reception still sets it, unlike a correction.
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
      await c.query(
        "UPDATE receptions SET received_at = received_at - interval '1 day' WHERE id = $1",
        [r.id],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    as("reception");
    const first = inDays(3);
    expect(landing(await estimate(r.id, { date: first, time: "16:30" }))).toBe(
      `/app/recepciones/${r.id}?aviso=fecha-estimada`,
    );
    as("admin");
    const second = inDays(4);
    expect(landing(await estimate(r.id, { date: second, time: "09:00" }))).toBe(
      `/app/recepciones/${r.id}?aviso=fecha-estimada`,
    );
    const seen = await receptionById(shop.ctx.mechanic, r.id);
    expect(seen).toMatchObject({
      promisedAt: moment(second, "09:00"),
      estimateClosed: "rol",
    });
    expect(seen!.estimates).toEqual([
      expect.objectContaining({
        at: moment(second, "09:00"),
        by: expect.any(String),
        setAt: expect.any(Date),
      }),
      expect.objectContaining({ at: moment(first, "16:30") }),
    ]);
    expect(seen!.estimates[0].by).not.toBe(seen!.estimates[1].by);
    const record = (await listMembershipEvents(shop.ctx.owner, { size: 50 }))
      .events;
    const lines = record.filter(
      (e) => e.action === "reception.estimated" && e.reception?.id === r.id,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      detail: null,
      actorName: expect.any(String),
    });
  });

  it("a past hour, a day past the receipt's year (named, F2-J4), or the date it already has is said at its field; nothing is written", async () => {
    const r = await received();
    as("owner");
    expect(
      await estimate(r.id, { date: crDay(new Date()), time: "00:00" }),
    ).toMatchObject({ ok: false, fieldErrors: { time: expect.any(String) } });
    expect(
      await estimate(r.id, { date: inDays(-1), time: "10:00" }),
    ).toMatchObject({ ok: false, fieldErrors: { date: expect.any(String) } });
    const last = lastEstimateDay((await row(r.id)).received_at);
    expect(
      await estimate(r.id, { date: addDays(last, 1), time: "10:00" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { date: `Elija una fecha hasta el ${dayLong(last)}.` },
    });
    expect(await row(r.id)).toMatchObject({ promised_at: null });
    expect(await estimate(r.id, { date: last, time: "10:00" })).not.toEqual(
      expect.objectContaining({ ok: false }),
    );
    expect(crDay((await row(r.id)).promised_at)).toBe(last);
    const day = inDays(2);
    await estimate(r.id, { date: day, time: "10:00" });
    const revision = (await row(r.id)).revision;
    expect(await estimate(r.id, { date: day, time: "10:00" })).toMatchObject({
      ok: false,
      fieldErrors: { date: "Esa ya es la fecha estimada: elija otra." },
    });
    expect((await row(r.id)).revision).toBe(revision);
    expect((await receptionById(shop.ctx.owner, r.id))!.estimates).toHaveLength(
      2,
    );
  });

  it("a mechanic and another shop's member are refused; nothing is written", async () => {
    const r = await received();
    as("mechanic");
    expect(
      await estimate(r.id, { date: inDays(2), time: "10:00" }),
    ).toMatchObject({ ok: false, error: "Su rol no permite esta acción." });
    as("owner", other);
    expect(
      await estimate(r.id, { date: inDays(2), time: "10:00" }, other),
    ).toMatchObject({
      ok: false,
      error: "Esa recepción no está en el taller.",
    });
    expect(await row(r.id)).toMatchObject({ promised_at: null });
  });

  it("a reception voided while the page was open lands on its page, said; its customer erased, too (F2-K2)", async () => {
    const voided = await received();
    as("owner");
    const f = new FormData();
    f.set("shopId", shop.shopId);
    f.set("formToken", newFormToken());
    f.set("receptionId", voided.id);
    f.set("reason", "Se recibió dos veces.");
    await voidReceptionAction(f).catch(() => {});
    expect(
      landing(await estimate(voided.id, { date: inDays(2), time: "10:00" })),
    ).toBe(`/app/recepciones/${voided.id}?aviso=fecha-anulada`);
    expect(await row(voided.id)).toMatchObject({ promised_at: null });

    const erased = await received();
    await eraseCustomer(shop.ctx.owner, erased.customer);
    expect(
      landing(await estimate(erased.id, { date: inDays(2), time: "10:00" })),
    ).toBe(`/app/recepciones/${erased.id}?aviso=fecha-borrado`);
    expect(await row(erased.id)).toMatchObject({ promised_at: null });
  });

  it("one waiting for the customer's acceptance takes it too", async () => {
    const r = await received("link");
    as("reception");
    expect(
      landing(await estimate(r.id, { date: inDays(5), time: "08:00" })),
    ).toBe(`/app/recepciones/${r.id}?aviso=fecha-estimada`);
    expect(await receptionById(shop.ctx.owner, r.id)).toMatchObject({
      promisedAt: moment(inDays(5), "08:00"),
      accepted: { via: "link", pending: true },
    });
  });

  it("without scripts, a field's problem comes back to the estimate's page, carried", async () => {
    const r = await received();
    as("owner");
    fake.scripts = false;
    const to = landing(
      await estimate(r.id, { date: crDay(new Date()), time: "00:00" }),
    );
    expect(to).toMatch(
      new RegExp(`^/app/recepciones/${r.id}/fecha\\?respuesta=[\\w-]+$`),
    );
    expect(
      await carriedAnswer({
        respuesta: new URL(to, "http://x").searchParams.get("respuesta")!,
      }),
    ).toMatchObject({ fieldErrors: { time: expect.any(String) } });
  });
});

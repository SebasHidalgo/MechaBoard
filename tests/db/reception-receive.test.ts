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
import { yearOn } from "@/lib/calendar";
import { NOTICE } from "@/lib/customer-notice";
import { flashOf } from "@/lib/flash";
import type { Role } from "@/shared/permissions";
import { eraseCustomer } from "./support/erase";
import { as as inContext } from "./support/contexts";
import { sessionOn } from "./support/link-session";
import { teamShop } from "./support/team";
import { mobile, plateOf } from "../support/unique";

// Receiving at the counter (F2-H, R8's step 8, R14, R18): the action and the module, called directly; each rule step 8 shows, the server holds.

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
// The files of photos taken out go after the answer (dropTakenOut): the photo module's tests cover it.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: () => {},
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
const cache = vi.hoisted(() => ({ paths: [] as string[] }));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => cache.paths.push(path),
  cacheLife: () => {},
}));

const {
  startReceptionAction,
  saveStepAction,
  receiveReceptionAction,
  discardDraftAction,
} = await import("@/app/(app)/app/recibir/actions");
const { createCustomer, customerTrail } =
  await import("@/server/modules/customers/customers");
const { createVehicle, vehicleTrail } =
  await import("@/server/modules/customers/vehicles");
const {
  draftById,
  draftCount,
  draftsInProgress,
  findPlate,
  receiveReception,
  receptionById,
  reviewedOf,
  shopTerms,
} = await import("@/server/modules/receptions/receptions");
const { deleteExpiredEvidence } =
  await import("@/server/modules/receptions/retention");
const { linkPanel, makeLink, receiptOf } =
  await import("@/server/modules/receptions/links");
const { carriedAnswer } = await import("@/server/actions/carry");
const { newFormToken } = await import("@/server/actions/once");
const { ACCEPTED_BY_MAX, crDay, REVIEW_AGAIN } =
  await import("@/lib/acceptance");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
const plates = new Set<string>();
function plate() {
  for (;;) {
    const p = plateOf("RÑ");
    if (!plates.has(p)) return plates.add(p) && p;
  }
}

const as = (role: Role, s = shop) => {
  fake.session = { ctx: s.ctx[role] };
};
const form = (fields: Record<string, string>, s = shop) => {
  const f = new FormData();
  f.set("shopId", s.shopId);
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
async function car(name = "Ana Ñ Recibe", s = shop) {
  const customer = (
    await createCustomer(s.ctx.owner, { kind: "person", name, phone: mobile() })
  ).id;
  const vehicle = (
    await createVehicle(s.ctx.owner, {
      customerId: customer,
      plate: plate(),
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
  return { customer, vehicle };
}
const revisionOf = async (id: string) =>
  (await owner.query("SELECT revision FROM receptions WHERE id = $1", [id]))
    .rows[0]?.revision as number;
const saved = (id: string, step: number, fields: Record<string, string>) =>
  revisionOf(id).then((revision) =>
    saveStepAction(
      form({
        receptionId: id,
        step: String(step),
        revision: String(revision),
        ...(step === 5 && { drawing: "car" }),
        ...fields,
      }),
    ).catch((e: unknown) => e),
  );
// A draft through every step, as reception: ready to receive.
async function ready(s = shop) {
  const c = await car("Ana Ñ Recibe", s);
  as("reception", s);
  const to = landing(
    await startReceptionAction(form({ vehicleId: c.vehicle }, s)).catch(
      (e) => e,
    ),
  );
  const id = /recepcion=([0-9a-f-]{36})/.exec(to)![1];
  await saved(id, 2, { broughtBy: "1", broughtByName: "Beto Ñ Trae" });
  await saved(id, 3, { reported: "Frenos." });
  await saved(id, 4, { odometerUnreadable: "1", fuel: "2" });
  await saved(id, 5, { noDamage: "1" });
  await saved(id, 6, { nothingLeft: "1" });
  await saved(id, 7, { photosNone: "1", photosNoneReason: "Sin cámara." });
  return { ...c, id };
}
// Step 8 as the page sends it: accepted at the counter, the box ticked for what the page shows, a name; no date since F2-J3.
async function step8(id: string, more: Record<string, string> = {}) {
  const d = await draftById(shop.ctx.owner, id);
  const { rows } = await owner.query(
    "SELECT name, phone FROM shops WHERE id = $1",
    [shop.shopId],
  );
  return {
    receptionId: id,
    via: "counter",
    agreed: d ? reviewedOf(d, shopTerms(rows[0])) : "",
    acceptedBy: "  Ana Ñ Recibe ",
    formToken: newFormToken(),
    ...more,
  };
}
const receive = async (fields: Record<string, string>, s = shop) =>
  receiveReceptionAction(form(fields, s)).catch((e: unknown) => e);
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];

beforeAll(async () => {
  shop = await teamShop("Recibir aceptación");
  other = await teamShop("Recibir aceptación vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.scripts = true;
  cache.paths.length = 0;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("receiving (F2-H)", () => {
  it("turns the draft into a reception: its number, who accepted, the text with the shop's name, no date yet, and lands on its page", async () => {
    const d = await ready();
    const before = await draftCount(shop.ctx.reception);
    expect(
      landing(
        await receive(
          await step8(d.id, {
            date: crDay(new Date(Date.now() + 86_400_000)),
            time: "10:00",
          }),
        ),
      ),
    ).toBe(`/app/recepciones/${d.id}?aviso=recepcion-lista`);
    const r = await row(d.id);
    expect(r).toMatchObject({
      status: "received",
      step: 8,
      promised_at: null,
      accepted_via: "counter",
      accepted_by: "Ana Ñ Recibe",
      accepted_staff_id: shop.ctx.reception.profileId,
      terms_version: "1.1",
      // The privacy notice in force, beside the text's version (F2-K2).
      notice_version: NOTICE.version,
    });
    expect(
      (await receptionById(shop.ctx.reception, d.id))!.accepted!.notice,
    ).toBe(NOTICE.version);
    expect(r.number).toBeGreaterThan(0);
    const { rows: names } = await owner.query(
      "SELECT name FROM shops WHERE id = $1",
      [shop.shopId],
    );
    expect(r.terms_text).toContain(
      `El cliente revisó lo que ${names[0].name} anotó`,
    );
    expect(r.terms_text).toContain(
      "le informa la fecha estimada de entrega después del diagnóstico",
    );
    // It leaves «En curso», and its count, which «Recibir» hears live.
    expect(await draftCount(shop.ctx.reception)).toBe(before - 1);
    expect(
      (await draftsInProgress(shop.ctx.reception)).map((x) => x.id),
    ).not.toContain(d.id);
    expect(await draftById(shop.ctx.reception, d.id)).toBeNull();
    expect(cache.paths).toContain("/app/recibir");
  });

  it("checks the required steps first, in order: the customer, the report, the reading, the damages, the belongings, the photos; the draft stays", async () => {
    const c = await car();
    as("reception");
    const to = landing(
      await startReceptionAction(form({ vehicleId: c.vehicle })).catch(
        (e) => e,
      ),
    );
    const id = /recepcion=([0-9a-f-]{36})/.exec(to)![1];
    expect(await receive(await step8(id))).toMatchObject({
      ok: false,
      error: "Primero confirme el cliente, en el paso 2.",
    });
    await saved(id, 2, {});
    const steps: [number, Record<string, string>, string][] = [
      [
        3,
        { reported: "Frenos." },
        "Primero anote lo que reporta el cliente, en el paso 3.",
      ],
      [
        4,
        { odometer: "1000", fuelUnreadable: "1" },
        "Primero anote el kilometraje y el combustible, en el paso 4.",
      ],
      [5, { noDamage: "1" }, "Primero anote los daños, en el paso 5."],
      [6, { item_jack: "1" }, "Primero anote las pertenencias, en el paso 6."],
      [
        7,
        { photosNone: "1", photosNoneReason: "Sin cámara." },
        "Primero tome las fotos, o marque que no se pudieron tomar, en el paso 7.",
      ],
    ];
    for (const [n, fields, error] of steps) {
      expect(await receive(await step8(id))).toMatchObject({
        ok: false,
        error,
      });
      await saved(id, n, fields);
    }
    expect((await row(id)).status).toBe("draft");
    expect(landing(await receive(await step8(id)))).toBe(
      `/app/recepciones/${id}?aviso=recepcion-lista`,
    );
  });

  it("says at its field how it is accepted not chosen, the box not ticked and no name; nothing is received", async () => {
    const d = await ready();
    const cases: [Record<string, string>, Record<string, string>][] = [
      [{ via: "" }, { via: "Elija si el cliente acepta aquí o por enlace." }],
      [
        { via: "mañana" },
        { via: "Elija si el cliente acepta aquí o por enlace." },
      ],
      [
        { agreed: "" },
        { agreed: "Marque que el cliente revisó y está de acuerdo." },
      ],
      [
        { acceptedBy: "  " },
        { acceptedBy: "Escriba el nombre de quien acepta." },
      ],
      [
        { acceptedBy: "ñ".repeat(ACCEPTED_BY_MAX + 1) },
        {
          acceptedBy: `Escriba el nombre de quien acepta, hasta ${ACCEPTED_BY_MAX} letras.`,
        },
      ],
      // A box sent for no page: not what the customer reviewed.
      [{ agreed: "x" }, { agreed: REVIEW_AGAIN.anotado }],
    ];
    for (const [sent, fieldErrors] of cases)
      expect(
        await receive(await step8(d.id, sent)),
        JSON.stringify(sent),
      ).toMatchObject({ ok: false, fieldErrors });
    expect((await row(d.id)).status).toBe("draft");
  });

  it("«El cliente no está: aceptará por enlace» takes every step still, gives the number, and waits for the customer: no box, no name, no time (F2-J3)", async () => {
    const c = await car();
    as("reception");
    const early = landing(
      await startReceptionAction(form({ vehicleId: c.vehicle })).catch(
        (e) => e,
      ),
    );
    const unready = /recepcion=([0-9a-f-]{36})/.exec(early)![1];
    const away = { via: "link", agreed: "", acceptedBy: "" };
    expect(await receive(await step8(unready, away))).toMatchObject({
      ok: false,
      error: "Primero confirme el cliente, en el paso 2.",
    });
    const d = await ready();
    // The link's code goes to an email, typed here when the customer has none (F2-J4).
    const sent = { ...away, acceptedBy: "X", email: "ana.recibe@example.com" };
    expect(landing(await receive(await step8(d.id, sent)))).toBe(
      `/app/recepciones/${d.id}?aviso=recepcion-pendiente`,
    );
    const r = await row(d.id);
    expect(r).toMatchObject({
      status: "received",
      accepted_via: "link",
      accepted_by: null,
      accepted_staff_id: null,
      accepted_at: null,
      promised_at: null,
      terms_version: "1.1",
    });
    expect(r.number).toBeGreaterThan(0);
    expect(r.terms_text).toContain("está de acuerdo");
    expect(await receptionById(shop.ctx.mechanic, d.id)).toMatchObject({
      accepted: { via: "link", by: null, at: null, pending: true },
    });
  });

  it("«aceptará por enlace» needs the customer's email: none, or a bad one, is said at its field; a typed one is saved to them with an edit's line; one they have needs none (F2-J4)", async () => {
    const away = { via: "link", agreed: "", acceptedBy: "" };
    const d = await ready();
    const emailOf = async (id: string) =>
      (await owner.query("SELECT email FROM customers WHERE id = $1", [id]))
        .rows[0].email as string | null;
    const edits = async (id: string) =>
      (
        await owner.query(
          "SELECT detail FROM customer_events WHERE customer_id = $1 AND action = 'customer.updated'",
          [id],
        )
      ).rows.map((e) => e.detail);
    expect(await receive(await step8(d.id, away))).toMatchObject({
      ok: false,
      fieldErrors: {
        email:
          "Escriba el correo del cliente: ahí le llega el código para abrir el enlace.",
      },
    });
    expect(
      await receive(await step8(d.id, { ...away, email: "ana arroba" })),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        email: "Escriba un correo válido, como nombre@correo.com.",
      },
    });
    expect((await row(d.id)).status).toBe("draft");
    expect(await emailOf(d.customer)).toBeNull();
    const sent = await step8(d.id, { ...away, email: " Ana.Sin@Example.com " });
    expect(landing(await receive(sent))).toBe(
      `/app/recepciones/${d.id}?aviso=recepcion-pendiente`,
    );
    expect(await emailOf(d.customer)).toBe("ana.sin@example.com");
    expect(await edits(d.customer)).toEqual(["email"]);
    const e = await ready();
    await owner.query("UPDATE customers SET email = $2 WHERE id = $1", [
      e.customer,
      "ana.con@example.com",
    ]);
    expect(landing(await receive(await step8(e.id, away)))).toBe(
      `/app/recepciones/${e.id}?aviso=recepcion-pendiente`,
    );
    expect(await emailOf(e.customer)).toBe("ana.con@example.com");
    expect(await edits(e.customer)).toEqual(["email"]);
  });

  it("«por enlace» waits for an edit of the customer under way: the email that edit saves stays, the one typed is not written over it (F2-J4)", async () => {
    const d = await ready();
    const sent = await step8(d.id, {
      via: "link",
      agreed: "",
      acceptedBy: "",
      email: "ana.tecleado@example.com",
    });
    const editing = await owner.connect();
    try {
      await editing.query("BEGIN");
      await editing.query("UPDATE customers SET email = $2 WHERE id = $1", [
        d.customer,
        "ana.editado@example.com",
      ]);
      const receiving = receive(sent);
      // Receiving waits on the customer's row (FOR SHARE) until the edit commits.
      await expect
        .poll(
          async () =>
            (
              await owner.query(
                "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'transactionid'",
              )
            ).rows[0].n,
          { timeout: 10_000 },
        )
        .toBeGreaterThan(0);
      await editing.query("COMMIT");
      expect(landing(await receiving)).toBe(
        `/app/recepciones/${d.id}?aviso=recepcion-pendiente`,
      );
    } finally {
      await editing.query("ROLLBACK");
      editing.release();
    }
    const { rows } = await owner.query(
      "SELECT email FROM customers WHERE id = $1",
      [d.customer],
    );
    expect(rows[0].email).toBe("ana.editado@example.com");
  });

  it("refuses a page left behind: someone saved a step since, so the box goes and step 8 is drawn again", async () => {
    const d = await ready();
    const sent = await step8(d.id);
    await saved(d.id, 3, { reported: "Frenos." });
    expect(await receive(sent)).toMatchObject({
      ok: false,
      fieldErrors: { agreed: REVIEW_AGAIN.anotado },
    });
    expect(cache.paths).toContain("/app/recibir");
    expect((await row(d.id)).status).toBe("draft");
    // Before the scripts: step 8 again, the answer carried.
    fake.scripts = false;
    const to = landing(await receive({ ...sent, formToken: newFormToken() }));
    expect(to).toMatch(
      new RegExp(`^/app/recibir\\?recepcion=${d.id}&paso=8&respuesta=[\\w-]+$`),
    );
    const answer = await carriedAnswer({
      respuesta: new URL(to, "http://x").searchParams.get("respuesta")!,
    });
    expect(answer).toMatchObject({
      fieldErrors: { agreed: REVIEW_AGAIN.anotado },
    });
  });

  it("the box is for what the customer reviewed: the vehicle, its owner or the shop's text changed since unticks it; the text kept is the one shown", async () => {
    const d = await ready();
    const shown = await revisionOf(d.id);
    const { rows: before } = await owner.query(
      "SELECT name FROM shops WHERE id = $1",
      [shop.shopId],
    );
    // Each cause in its own words (F2-H2): the shop's text is not «lo anotado».
    const changes: [string, string, keyof typeof REVIEW_AGAIN][] = [
      ["UPDATE vehicles SET year = 2001 WHERE id = $1", d.vehicle, "vehiculo"],
      [
        "UPDATE customers SET name = 'Ana Ñ Otra' WHERE id = $1",
        d.customer,
        "cliente",
      ],
      [
        "UPDATE shops SET name = name || ' Ñ' WHERE id = $1",
        shop.shopId,
        "texto",
      ],
    ];
    for (const [sql, id, cause] of changes) {
      const sent = await step8(d.id);
      await owner.query(sql, [id]);
      expect(await receive(sent), sql).toMatchObject({
        ok: false,
        changed: true,
        error: REVIEW_AGAIN[cause],
        fieldErrors: { agreed: REVIEW_AGAIN[cause] },
      });
    }
    // None of them is the draft's own row: its revision never moved.
    expect(await revisionOf(d.id)).toBe(shown);
    expect((await row(d.id)).status).toBe("draft");
    // What step 8 does not show, the owner's phone, leaves the box as it is.
    const sent = await step8(d.id);
    await owner.query("UPDATE customers SET phone = $2 WHERE id = $1", [
      d.customer,
      `+506${mobile()}`,
    ]);
    expect(landing(await receive(sent))).toBe(
      `/app/recepciones/${d.id}?aviso=recepcion-lista`,
    );
    const { rows } = await owner.query("SELECT name FROM shops WHERE id = $1", [
      shop.shopId,
    ]);
    expect(rows[0].name).toMatch(/ Ñ$/);
    expect((await row(d.id)).terms_text).toContain(
      `El cliente revisó lo que ${rows[0].name} anotó`,
    );
    await owner.query("UPDATE shops SET name = $2 WHERE id = $1", [
      shop.shopId,
      before[0].name,
    ]);
  });

  it("reads the vehicle and its owner as they are when it records: an edit not yet committed is waited for, then refuses the box", async () => {
    const d = await ready();
    const sent = await step8(d.id);
    const editor = await owner.connect();
    try {
      await editor.query("BEGIN");
      await editor.query(
        "UPDATE customers SET name = 'Ana Ñ Mientras' WHERE id = $1",
        [d.customer],
      );
      const { rows } = await editor.query("SELECT pg_backend_pid() AS pid");
      const answer = receive(sent);
      // Until receiving waits on the edit, or answers without waiting.
      const waits = async () => {
        for (let i = 0; i < 200; i++) {
          const { rows: w } = await owner.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
            [rows[0].pid],
          );
          if (w[0].n) return;
          await new Promise((r) => setTimeout(r, 25));
        }
      };
      await Promise.race([answer, waits()]);
      await editor.query("COMMIT");
      expect(await answer).toMatchObject({
        ok: false,
        fieldErrors: { agreed: REVIEW_AGAIN.cliente },
      });
    } finally {
      editor.release();
    }
    expect((await row(d.id)).status).toBe("draft");
  });

  it("only one of two people receiving the same draft at once receives it; the other is told, and the trail has one line", async () => {
    const d = await ready();
    const [a, b] = [await step8(d.id), await step8(d.id)];
    // Each with their own session, at the same moment.
    const answers = await Promise.all([
      receiveReception(shop.ctx.reception, d.id, a),
      receiveReception(shop.ctx.admin, d.id, b),
    ]);
    expect(answers.filter((x) => x.ok)).toHaveLength(1);
    expect(answers.find((x) => !x.ok)).toEqual({
      ok: false,
      codes: ["recepcion.recibida"],
    });
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM customer_events WHERE reception_id = $1 AND action = 'reception.received'",
      [d.id],
    );
    expect(rows[0].n).toBe(1);
    // The action says it, and keeps the page: the reception's own notice with what was typed (ReceptionGone).
    as("admin");
    expect(await receive({ ...b, formToken: newFormToken() })).toMatchObject({
      ok: false,
      tone: "warning",
      error:
        "Otra persona ya recibió este vehículo. Lo que usted escribió no se guardó.",
      values: expect.objectContaining({ acceptedBy: b.acceptedBy }),
    });
    expect(cache.paths).toContain("/app/recibir");
  });

  it("a step saved or the draft discarded on a page left open once someone else received it says so, and lands on the reception", async () => {
    const d = await ready();
    const shown = String(await revisionOf(d.id));
    await receive(await step8(d.id));
    as("admin");
    const step = (more: Record<string, string> = {}) =>
      saveStepAction(
        form({
          receptionId: d.id,
          step: "3",
          revision: shown,
          reported: "Ruido al frenar.",
          formToken: newFormToken(),
          ...more,
        }),
      ).catch((e: unknown) => e);
    expect(await step()).toMatchObject({
      ok: false,
      tone: "warning",
      changed: true,
      error:
        "Otra persona ya recibió este vehículo. Lo que usted escribió no se guardó.",
    });
    // Received comes before the fields: a step that would not pass says the same, with no field marked (F2-H2).
    const invalid = await step({
      step: "2",
      broughtBy: "1",
      broughtByName: "Ana Solís",
      broughtByPhone: "12",
    });
    expect(invalid).toMatchObject({
      ok: false,
      error:
        "Otra persona ya recibió este vehículo. Lo que usted escribió no se guardó.",
    });
    expect(invalid).not.toHaveProperty("fieldErrors");
    expect(
      await discardDraftAction(
        form({ receptionId: d.id, revision: shown }),
      ).catch((e: unknown) => e),
    ).toMatchObject({
      ok: false,
      tone: "warning",
      rowChanged: true,
      error: "Otra persona ya recibió este vehículo: ya no se puede descartar.",
    });
    // Without the scripts, on the reception, saying the step was not saved.
    fake.scripts = false;
    expect(landing(await step())).toBe(
      `/app/recepciones/${d.id}?aviso=recepcion-paso-sin-guardar`,
    );
    expect(flashOf("recepcion-paso-sin-guardar")).toEqual({
      variant: "warning",
      text: "Esa recepción ya se recibió: lo que usted escribió en ese paso no se guardó. Así quedó.",
    });
    expect((await row(d.id)).reported).toBe("Frenos.");
  });

  it("a double tap of «Recibir» lands both on the reception; before the scripts, a late one lands there too, said", async () => {
    const d = await ready();
    const sent = await step8(d.id);
    expect(landing(await receive(sent))).toBe(
      `/app/recepciones/${d.id}?aviso=recepcion-lista`,
    );
    expect(landing(await receive(sent))).toBe(
      `/app/recepciones/${d.id}?aviso=recepcion-lista`,
    );
    fake.scripts = false;
    expect(landing(await receive({ ...sent, formToken: newFormToken() }))).toBe(
      `/app/recepciones/${d.id}?aviso=recepcion-recibida`,
    );
  });

  it("is refused to a mechanic; another shop's draft is not there", async () => {
    const d = await ready();
    as("mechanic");
    expect(await receive(await step8(d.id))).toMatchObject({ ok: false });
    as("owner", other);
    expect(await receive(await step8(d.id), other)).toMatchObject({
      ok: false,
      error:
        "Esta recepción ya no está: la descartaron, o pasó 7 días sin cambios.",
    });
    fake.scripts = false;
    expect(landing(await receive(await step8(d.id), other))).toBe(
      "/app/recibir?aviso=recepcion-no-esta",
    );
    expect((await row(d.id)).status).toBe("draft");
  });
});

describe("the received reception", () => {
  it("shows what was recorded and accepted to every member, the phone of who brought it to the roles that see contacts (R12); another shop sees nothing", async () => {
    const d = await ready();
    await saved(d.id, 2, {
      broughtBy: "1",
      broughtByName: "Beto Ñ Trae",
      broughtByPhone: "8888-1234",
    });
    await receive(await step8(d.id));
    for (const role of ["owner", "admin", "reception", "mechanic"] as const)
      expect(await receptionById(shop.ctx[role], d.id)).toMatchObject({
        id: d.id,
        owner: { id: d.customer, name: "Ana Ñ Recibe" },
        broughtByName: "Beto Ñ Trae",
        broughtByPhone: role === "mechanic" ? null : "+50688881234",
        damages: [],
        accepted: {
          via: "counter",
          by: "Ana Ñ Recibe",
          staff: expect.any(String),
          version: "1.1",
          text: expect.stringContaining("El cliente revisó lo que"),
        },
      });
    expect(await receptionById(other.ctx.owner, d.id)).toBeNull();
    // A draft has no received page.
    const open = await ready();
    expect(await receptionById(shop.ctx.owner, open.id)).toBeNull();
  });

  it("keeps the customer as received; an erasure takes their name, ends their link, and leaves the words, who accepted and the corrections' words to the owner and the admin for 12 months (R16, R18, F2-I2, F2-J)", async () => {
    const d = await ready();
    await receive(await step8(d.id));
    expect(
      await inContext(
        "app_user",
        {
          person: shop.ctx.admin.profileId,
          shop: shop.shopId,
          settings: { "app.correcting": "on" },
        },
        "UPDATE receptions SET reported = 'Frenos y ruido.' WHERE id = $1 RETURNING id",
        [d.id],
      ),
    ).toEqual([{ id: d.id }]);
    await owner.query(
      "UPDATE customers SET name = 'Ana Ñ Cambiada' WHERE id = $1",
      [d.customer],
    );
    expect((await receptionById(shop.ctx.owner, d.id))?.owner.name).toBe(
      "Ana Ñ Recibe",
    );
    // The customer's link opens until the erasure, which ends it at once (F2-J); its code goes to their email (F2-J4).
    await owner.query("UPDATE customers SET email = $2 WHERE id = $1", [
      d.customer,
      "ana.recibe@example.com",
    ]);
    const link = await makeLink(shop.ctx.reception, d.id);
    if (!link.ok) throw new Error(link.code);
    const session = await sessionOn(link.token);
    expect(await receiptOf(link.token, "203.0.113.7", session)).toMatchObject({
      reported: "Frenos y ruido.",
    });
    await eraseCustomer(shop.ctx.owner, d.customer);
    expect(await receiptOf(link.token, "203.0.113.8", session)).toBeNull();
    const panel = await linkPanel(shop.ctx.owner, d.id);
    expect(panel).toMatchObject({
      lines: [{ revokedAt: expect.any(Date), revokedBy: expect.any(String) }],
      closed: "borrado",
      whatsapp: false,
    });
    // The panel never carries a phone: WhatsApp's message is the server's (F2-J2).
    expect(panel).not.toHaveProperty("phone");
    expect(await makeLink(shop.ctx.owner, d.id)).toEqual({
      ok: false,
      code: "cliente.borrado",
    });
    const until = yearOn((await row(d.id)).received_at);
    const text = expect.stringContaining("El cliente revisó lo que");
    for (const role of ["owner", "admin"] as const)
      expect(await receptionById(shop.ctx[role], d.id), role).toMatchObject({
        owner: { name: null },
        broughtByName: null,
        reported: "Frenos y ruido.",
        keptUntil: until,
        restricted: false,
        accepted: { by: "Ana Ñ Recibe", text },
        corrections: [
          {
            part: "reported",
            before: { reported: "Frenos." },
            after: { reported: "Frenos y ruido." },
          },
        ],
      });
    for (const role of ["reception", "mechanic"] as const)
      expect(await receptionById(shop.ctx[role], d.id), role).toMatchObject({
        owner: { name: null },
        reported: null,
        keptUntil: null,
        // The page says the words are kept out of their sight, never «Nada anotado».
        restricted: true,
        accepted: { by: null, text },
        corrections: [
          {
            part: "reported",
            before: { reported: null },
            after: { reported: null },
          },
        ],
      });
  });

  it("keeps nothing of one already 12 months old at its erasure: no role is told its words are kept (R16, F2-I2's review)", async () => {
    const d = await ready();
    await receive(await step8(d.id));
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
      await c.query(
        "UPDATE receptions SET received_at = received_at - interval '13 months', accepted_at = accepted_at - interval '13 months' WHERE id = $1",
        [d.id],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    await eraseCustomer(shop.ctx.owner, d.customer);
    for (const role of ["owner", "admin", "reception", "mechanic"] as const)
      expect(await receptionById(shop.ctx[role], d.id), role).toMatchObject({
        reported: null,
        keptUntil: null,
        restricted: false,
      });
  });

  it("is still found after an erasure: «Recibir» finds its vehicle by the plate, and the vehicle's history lists it by its number", async () => {
    const d = await ready();
    await receive(await step8(d.id));
    const { number, plate_snapshot: plate } = await row(d.id);
    await eraseCustomer(shop.ctx.owner, d.customer);
    const found = await findPlate(shop.ctx.reception, plate);
    expect(found.exact).toMatchObject({
      vehicle: { id: d.vehicle },
      owner: { erased: true },
      lastVisit: { at: expect.any(Date) },
    });
    for (const role of ["owner", "admin"] as const)
      expect(
        (await vehicleTrail(shop.ctx[role], d.vehicle)).events,
        role,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: "reception.received",
            reception: { id: d.id, number, status: "received" },
          }),
        ]),
      );
  });

  it("shows an erased customer's words to no one once 12 months old, and the daily job deletes them", async () => {
    const due = await ready();
    await receive(await step8(due.id));
    const kept = await ready();
    await receive(await step8(kept.id));
    await eraseCustomer(shop.ctx.owner, due.customer);
    await eraseCustomer(shop.ctx.owner, kept.customer);
    await owner.query(
      "UPDATE reception_evidence SET created_at = now() - interval '13 months', kept_until = now() - interval '1 minute' WHERE reception_id = $1",
      [due.id],
    );
    expect(await receptionById(shop.ctx.owner, due.id)).toMatchObject({
      reported: null,
      keptUntil: null,
      accepted: { by: null },
    });
    expect(await deleteExpiredEvidence()).toBeGreaterThanOrEqual(1);
    const left = await owner.query(
      "SELECT reception_id FROM reception_evidence WHERE reception_id = ANY($1)",
      [[due.id, kept.id]],
    );
    expect(left.rows).toEqual([{ reception_id: kept.id }]);
  });

  it("puts a line with its number in the customer's and the vehicle's trails", async () => {
    const d = await ready();
    await receive(await step8(d.id));
    const number = (await row(d.id)).number as number;
    const line = expect.objectContaining({
      action: "reception.received",
      reception: { id: d.id, number, status: "received" },
    });
    expect((await customerTrail(shop.ctx.owner, d.customer)).events).toEqual(
      expect.arrayContaining([line]),
    );
    expect((await vehicleTrail(shop.ctx.admin, d.vehicle)).events).toEqual(
      expect.arrayContaining([line]),
    );
  });
});

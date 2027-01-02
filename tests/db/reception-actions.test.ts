import { randomUUID } from "node:crypto";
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
import type { VehicleType } from "@/lib/customers";
import { damagesText } from "@/lib/damage";
import { missingOf, MOVE_PROBLEM, STEP_PROBLEM } from "@/lib/reception";
import { type FormStep, STEP_FIELDS } from "@/lib/step-values";
import type { Role } from "@/shared/permissions";
import { eraseCustomer } from "./support/erase";
import { delivered } from "../support/delivered";
import { teamShop } from "./support/team";
import { receiveAsOwner } from "../support/received";
import { giveVehicle } from "./support/open-page";
import { markedBefore } from "../support/marked-before";
import { mobile, plateOf } from "../support/unique";

// Receiving a vehicle's actions and module (F2-F), called directly: each rule a step shows, the server holds (docs/tenancy.md).

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  scripts: true,
  jar: new Map<string, string>(),
  // Someone else's save as the action reads the draft again.
  between: null as null | (() => Promise<unknown>),
}));
vi.mock("@/server/modules/receptions/receptions", async (original) => {
  const real =
    await original<typeof import("@/server/modules/receptions/receptions")>();
  return {
    ...real,
    draftById: async (...asked: Parameters<typeof real.draftById>) => {
      const d = await real.draftById(...asked);
      const save = fake.between;
      fake.between = null;
      await save?.();
      return d;
    },
  };
});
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
  discardDraftAction,
  restartReceptionAction,
} = await import("@/app/(app)/app/recibir/actions");
const { createCustomer } = await import("@/server/modules/customers/customers");
const { createVehicle } = await import("@/server/modules/customers/vehicles");
const {
  conflictOf,
  findPlate,
  draftById,
  draftCount,
  draftsInProgress,
  goneAs,
  openDraft,
} = await import("@/server/modules/receptions/receptions");
const { withShop } = await import("@/server/db/tenant");
const { valuesOf } = await import("@/app/(app)/app/recibir/parts");
const { deleteStaleDrafts } =
  await import("@/server/modules/receptions/retention");
const { carriedAnswer } = await import("@/server/actions/carry");
const { newFormToken } = await import("@/server/actions/once");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
// A plate of its own for each test, RÑ and five digits, never the same twice: of 38 random ones, two sometimes were.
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
async function car(
  name = "Ana Ñ Recibe",
  s = shop,
  type: VehicleType = "automobile",
) {
  const customer = (
    await createCustomer(s.ctx.owner, { kind: "person", name, phone: mobile() })
  ).id;
  const p = plate();
  const vehicle = (
    await createVehicle(s.ctx.owner, {
      customerId: customer,
      plate: p,
      noPlate: false,
      type,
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
  return { customer, vehicle, plate: p };
}
// «Sí, es este»: the draft's id, from where the action lands.
async function started(vehicleId: string, s = shop) {
  const to = landing(
    await startReceptionAction(form({ vehicleId }, s)).catch((e) => e),
  );
  const id = /^\/app\/recibir\?recepcion=([0-9a-f-]{36})&paso=2$/.exec(to)?.[1];
  expect(id).toBeDefined();
  return id!;
}
const revisionOf = async (id: string) =>
  (await owner.query("SELECT revision FROM receptions WHERE id = $1", [id]))
    .rows[0]?.revision as number | undefined;
const saved = (id: string, step: number, fields: Record<string, string>) =>
  revisionOf(id).then((revision) =>
    saveStepAction(
      form({
        receptionId: id,
        step: String(step),
        revision: String(revision),
        // Step 5's page names the drawing it showed: a car's, unless the test says another.
        ...(step === 5 && { drawing: "car" }),
        ...fields,
      }),
    ).catch((e: unknown) => e),
  );

// Each required step up to `last` answered, for a test about a later one (R8, F2-H3).
const ANSWERED: Record<number, Record<string, string>> = {
  2: {},
  3: { reported: "Ruido." },
  4: { odometer: "1000", fuel: "2" },
  5: { noDamage: "1" },
};
// A photo's row as the photo's route records it once Storage has its files (F2-I).
async function photo(reception: string, slot: string) {
  const id = randomUUID();
  const base = `${shop.shopId}/${reception}/${id}`;
  await owner.query(
    "INSERT INTO reception_photos (shop_id, id, reception_id, slot, path, thumb_path, bytes, width, height) VALUES ($1, $2, $3, $4, $5, $6, 1000, 1600, 1200)",
    [shop.shopId, id, reception, slot, `${base}.jpg`, `${base}-t.jpg`],
  );
  return id;
}
async function through(id: string, last: number) {
  for (let step = 2; step <= last; step++)
    expect(landing(await saved(id, step, ANSWERED[step]))).toContain(
      `&paso=${step + 1}`,
    );
}

beforeAll(async () => {
  shop = await teamShop("Recibir");
  other = await teamShop("Recibir vecino");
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

describe("starting", () => {
  it("lands on the customer's step, and a second start of the same vehicle on the same draft", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    as("admin");
    expect(await started(c.vehicle)).toBe(id);
    expect(
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM receptions WHERE vehicle_id = $1",
          [c.vehicle],
        )
      ).rows[0].n,
    ).toBe(1);
  });

  it("is refused to a mechanic, and for another shop's vehicle", async () => {
    const c = await car();
    as("mechanic");
    expect(
      await startReceptionAction(form({ vehicleId: c.vehicle })),
    ).toMatchObject({ ok: false });
    as("owner", other);
    expect(
      await startReceptionAction(form({ vehicleId: c.vehicle }, other)),
    ).toMatchObject({
      ok: false,
      error: "Ese vehículo ya no está en el taller.",
    });
    fake.scripts = false;
    expect(
      landing(
        await startReceptionAction(form({ vehicleId: c.vehicle }, other)).catch(
          (e) => e,
        ),
      ),
    ).toBe("/app/recibir?aviso=vehiculo-no-esta");
  });

  it("twice from one page (a double tap) lands both on the same draft", async () => {
    const c = await car();
    as("reception");
    const formToken = newFormToken();
    const tap = () =>
      startReceptionAction(form({ vehicleId: c.vehicle, formToken })).catch(
        (e: unknown) => landing(e),
      );
    const [a, b] = await Promise.all([tap(), tap()]);
    expect(a).toBe(b);
  });

  it("starts one again when the open draft goes between its insert and its read", async () => {
    const c = await car();
    as("reception");
    const gone = await started(c.vehicle);
    const id = await withShop(shop.ctx.reception, async (db) => {
      let raced = false;
      // Right after the insert meets the open draft, another person discards it.
      const racing = new Proxy(db, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key);
          if (key !== "$queryRaw" || typeof value !== "function") return value;
          return async (...args: unknown[]) => {
            const rows: unknown = await value.apply(target, args);
            if (!raced) {
              raced = true;
              await owner.query("DELETE FROM receptions WHERE id = $1", [gone]);
            }
            return rows;
          };
        },
      });
      return (await openDraft(racing, shop.shopId, c.vehicle)).id;
    });
    expect(id).not.toBe(gone);
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({ step: 1 });
  });

  it("says whether it made the draft, so a restart never writes over one another person opened (F2-F5)", async () => {
    const c = await car();
    as("reception");
    const made = await withShop(shop.ctx.reception, (db) =>
      openDraft(db, shop.shopId, c.vehicle),
    );
    expect(made.made).toBe(true);
    const met = await withShop(shop.ctx.reception, (db) =>
      openDraft(db, shop.shopId, c.vehicle),
    );
    expect(met).toMatchObject({ id: made.id, made: false });
  });
});

describe("each step", () => {
  it("keeps who brought it, its phone as the database stores it, and goes on to the report", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    cache.paths.length = 0;
    expect(
      landing(
        await saved(id, 2, {
          broughtBy: "1",
          broughtByName: "  Beto Ñ  ",
          broughtByPhone: "8888-1234",
        }),
      ),
    ).toBe(`/app/recibir?recepcion=${id}&paso=3`);
    // Drawn again: the step the router keeps (the browser's back) shows what was saved.
    expect(cache.paths).toContain("/app/recibir");
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 2,
      broughtByName: "Beto Ñ",
      broughtByPhone: "+50688881234",
      owner: { id: c.customer, name: "Ana Ñ Recibe" },
    });
  });

  it("«Lo trae otra persona» off keeps no one, whatever its fields hold, before the scripts too (F2-F4)", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await saved(id, 2, {
      broughtByName: "Beto Ñ",
      broughtByPhone: "8888-1234",
    });
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      broughtByName: null,
      broughtByPhone: null,
    });
    await saved(id, 2, {
      broughtBy: "1",
      broughtByName: "Beto Ñ",
      broughtByPhone: "8888-1234",
    });
    await saved(id, 2, {
      broughtByName: "Beto Ñ",
      broughtByPhone: "8888-1234",
    });
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      broughtByName: null,
      broughtByPhone: null,
    });
  });

  it("says at its field a phone without a name, a phone that is none, and a report too long", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    expect(
      await saved(id, 2, { broughtBy: "1", broughtByPhone: "8888-1234" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        broughtByName:
          "Escriba el nombre de quien lo trae: el teléfono va con un nombre.",
      },
    });
    expect(
      await saved(id, 2, {
        broughtBy: "1",
        broughtByName: "Beto",
        broughtByPhone: "1234",
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { broughtByPhone: expect.any(String) },
    });
    await saved(id, 2, {});
    expect(await saved(id, 3, { reported: "ñ".repeat(2001) })).toMatchObject({
      ok: false,
      fieldErrors: { reported: expect.any(String) },
    });
    expect(landing(await saved(id, 3, { reported: "Frenos. Ruido." }))).toBe(
      `/app/recibir?recepcion=${id}&paso=4`,
    );
  });

  it("reads the odometer however it was grouped, holds its limit and the fuel's five levels, then goes on to the damages", async () => {
    const c = await car();
    as("admin");
    const id = await started(c.vehicle);
    await through(id, 3);
    expect(
      await saved(id, 4, { odometer: "45 300 millas", fuel: "5" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { odometer: expect.any(String), fuel: expect.any(String) },
    });
    expect(
      await saved(id, 4, { odometer: "2.000.001", fuel: "1" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { odometer: expect.any(String) },
    });
    expect(
      landing(await saved(id, 4, { odometer: "45.300 km", fuel: "3" })),
    ).toBe(`/app/recibir?recepcion=${id}&paso=5`);
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 4,
      odometerKm: 45_300,
      fuel: 3,
    });
  });

  it("keeps the steps in order: none past the customer's before it, nor past the report before it (R8, F2-F5, F2-H3)", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    for (const step of [3, 4])
      expect(await saved(id, step, { reported: "Frenos." })).toMatchObject({
        ok: false,
        error: "Primero confirme el cliente, en el paso 2.",
      });
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 1,
      reported: null,
    });
    expect(landing(await saved(id, 2, {}))).toBe(
      `/app/recibir?recepcion=${id}&paso=3`,
    );
    // The report is required now: the reading's step waits for it.
    expect(await saved(id, 4, { odometer: "45300", fuel: "2" })).toMatchObject({
      ok: false,
      error: "Primero anote lo que reporta el cliente, en el paso 3.",
    });
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 2,
      odometerKm: null,
    });
  });

  it("refuses a save from a page left behind, and says the draft changed (a second tab)", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await saved(id, 2, {});
    const stale = String(await revisionOf(id));
    await saved(id, 3, { reported: "Frenos." });
    cache.paths.length = 0;
    expect(
      await saveStepAction(
        form({ receptionId: id, step: "3", revision: stale, reported: "Otro" }),
      ),
    ).toMatchObject({ ok: false, rowChanged: true });
    expect((await draftById(shop.ctx.owner, id))?.reported).toBe("Frenos.");
    // The page is drawn again with the saved revision, so the next save goes through.
    expect(cache.paths).toContain("/app/recibir");
  });

  it("refuses a NUL character in any step's text, at its field: the database's text takes none (F2-G2)", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    const nul = "a\0b";
    const words = expect.stringContaining("no se puede guardar");
    expect(
      await saved(id, 2, { broughtBy: "1", broughtByName: nul }),
    ).toMatchObject({ ok: false, fieldErrors: { broughtByName: words } });
    await saved(id, 2, {});
    expect(await saved(id, 3, { reported: nul })).toMatchObject({
      ok: false,
      fieldErrors: { reported: words },
    });
    await saved(id, 3, { reported: "Ruido." });
    expect(await saved(id, 4, { odometer: nul, fuel: "1" })).toMatchObject({
      ok: false,
      fieldErrors: { odometer: words },
    });
    await saved(id, 4, { odometer: "1000", fuel: "1" });
    expect(
      await saved(id, 5, { "kind_hood-dent": "1", note_hood: nul }),
    ).toMatchObject({ ok: false, fieldErrors: { note_hood: words } });
    await saved(id, 5, { noDamage: "1" });
    expect(
      await saved(id, 6, {
        item_other: "1",
        otherText: nul,
        belongingsNote: nul,
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { otherText: words, belongingsNote: words },
    });
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 5,
      broughtByName: null,
      reported: "Ruido.",
      damages: [],
      belongings: null,
      belongingsNote: null,
    });
    // The plate's search, step 1, takes it for no character at all.
    expect(
      (
        await findPlate(
          shop.ctx.reception,
          `${c.plate.slice(0, 3)}\0${c.plate.slice(3)}`,
        )
      ).exact?.vehicle.id,
    ).toBe(c.vehicle);
  });

  it("an erased owner's vehicle starts, stops past it until the owner is changed, then goes on; erasing takes open drafts", async () => {
    const c = await car("Borrada Ñ Recibe");
    as("reception");
    const before = await started(c.vehicle);
    await eraseCustomer(shop.ctx.owner, c.customer);
    expect(await draftById(shop.ctx.owner, before)).toBeNull();
    const id = await started(c.vehicle);
    expect(await saved(id, 2, {})).toMatchObject({
      ok: false,
      error:
        "El dueño de este vehículo fue borrado. Cámbielo en este paso antes de seguir.",
    });
    expect((await draftById(shop.ctx.owner, id))?.step).toBe(1);
    // «Cambiar dueño» from step 2: the draft takes the new owner at its next save, and goes on.
    const luis = (
      await createCustomer(shop.ctx.reception, {
        kind: "person",
        name: "Luis Ñ Nuevo",
        phone: mobile(),
      })
    ).id;
    await giveVehicle(shop.ctx.reception, c.vehicle, luis);
    expect(landing(await saved(id, 2, {}))).toBe(
      `/app/recibir?recepcion=${id}&paso=3`,
    );
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 2,
      owner: { id: luis, name: "Luis Ñ Nuevo" },
    });
  });

  it("a draft no longer there, before the scripts, lands on Recibir with its notice; a refusal on its own step", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    fake.scripts = false;
    const refused = landing(
      await saved(id, 2, { broughtBy: "1", broughtByPhone: "8888-1234" }),
    );
    expect(refused).toMatch(
      new RegExp(`^/app/recibir\\?recepcion=${id}&paso=2&respuesta=[\\w-]+$`),
    );
    const answer = await carriedAnswer({
      respuesta: new URL(refused, "http://x").searchParams.get("respuesta")!,
    });
    expect(answer).toMatchObject({
      ok: false,
      fieldErrors: { broughtByName: expect.any(String) },
    });
    await owner.query("DELETE FROM receptions WHERE id = $1", [id]);
    expect(landing(await saved(id, 3, { reported: "x" }))).toBe(
      "/app/recibir?aviso=recepcion-no-esta",
    );
  });

  it("another shop's draft is not there for this shop's members", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    as("owner", other);
    expect(
      await saveStepAction(
        form(
          { receptionId: id, step: "3", revision: "1", reported: "Intruso" },
          other,
        ),
      ),
    ).toMatchObject({ ok: false });
    expect(await draftById(other.ctx.owner, id)).toBeNull();
    expect((await draftById(shop.ctx.owner, id))?.reported).toBeNull();
  });
});

describe("the required steps (R8, F2-H3)", () => {
  // A draft past the customer's step, as reception.
  async function at2() {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await saved(id, 2, {});
    return { ...c, id };
  }
  const to = (id: string, n: number) =>
    `/app/recibir?recepcion=${id}&paso=${n}`;

  it("step 3: nothing reported is refused as the step's own rule (F2-I2); the customer's words, or a shortcut's sentence, go on", async () => {
    const { id } = await at2();
    for (const reported of ["", "  \n "])
      expect(await saved(id, 3, { reported })).toMatchObject({
        ok: false,
        fieldErrors: {
          [STEP_PROBLEM]:
            "Anote qué reporta el cliente: es la razón por la que trae el vehículo.",
        },
      });
    expect((await draftById(shop.ctx.owner, id))!.step).toBe(2);
    expect(landing(await saved(id, 3, { reported: "Frenos." }))).toBe(
      to(id, 4),
    );
  });

  it("step 4: a mileage or «No se puede leer el kilometraje», a level or «No se puede ver el combustible», never both of a pair", async () => {
    const { id } = await at2();
    await saved(id, 3, { reported: "Ruido." });
    expect(await saved(id, 4, {})).toMatchObject({
      ok: false,
      fieldErrors: {
        odometer:
          "Escriba el kilometraje, o marque «No se puede leer el kilometraje».",
        fuel: "Elija cuánto combustible tiene, o marque «No se puede ver el combustible».",
      },
    });
    expect(
      await saved(id, 4, {
        odometer: "45 300",
        odometerUnreadable: "1",
        fuel: "2",
        fuelUnreadable: "1",
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        odometerUnreadable:
          "Hay un kilometraje escrito. Bórrelo, o desmarque «No se puede leer el kilometraje».",
        fuelUnreadable:
          "Hay un nivel elegido. Quítelo, o desmarque «No se puede ver el combustible».",
      },
    });
    expect((await draftById(shop.ctx.owner, id))!.step).toBe(3);
    expect(
      landing(
        await saved(id, 4, { odometerUnreadable: "1", fuelUnreadable: "1" }),
      ),
    ).toBe(to(id, 5));
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      odometerKm: null,
      odometerUnreadable: true,
      fuel: null,
      fuelUnreadable: true,
    });
    expect(
      landing(await saved(id, 4, { odometer: "45 300", fuelUnreadable: "1" })),
    ).toBe(to(id, 5));
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      odometerKm: 45_300,
      odometerUnreadable: false,
      fuel: null,
      fuelUnreadable: true,
    });
  });

  it("step 6: nothing chosen, a note alone too, is refused at «No deja nada»; an item or «No deja nada» goes on", async () => {
    const { id } = await at2();
    await saved(id, 3, { reported: "Ruido." });
    await saved(id, 4, { odometer: "1000", fuel: "4" });
    await saved(id, 5, { noDamage: "1" });
    const asked: Record<string, string>[] = [
      {},
      { belongingsNote: "Va bajo el asiento." },
    ];
    for (const fields of asked)
      expect(await saved(id, 6, fields)).toMatchObject({
        ok: false,
        fieldErrors: {
          [STEP_PROBLEM]:
            "Marque al menos una pertenencia, o marque «No deja nada».",
        },
      });
    expect(landing(await saved(id, 6, { nothingLeft: "1" }))).toBe(to(id, 7));
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      belongings: [],
    });
  });

  it("step 7: the five photos, or «No se pudieron tomar fotos» and why; never both (F2-I)", async () => {
    const { id } = await at2();
    await saved(id, 3, { reported: "Ruido." });
    await saved(id, 4, { odometer: "1000", fuel: "4" });
    await saved(id, 5, { noDamage: "1" });
    await saved(id, 6, { nothingLeft: "1" });
    const refused = async (
      fields: Record<string, string>,
      at: Record<string, string>,
    ) =>
      expect(await saved(id, 7, fields)).toMatchObject({
        ok: false,
        fieldErrors: at,
      });
    await refused(
      {},
      {
        [STEP_PROBLEM]:
          "Tome las cinco fotos, o marque «No se pudieron tomar fotos» y diga por qué.",
      },
    );
    await refused(
      { photosNone: "1", photosNoneReason: "  " },
      { photosNoneReason: "Diga por qué no se pudieron tomar las fotos." },
    );
    await refused(
      { photosNone: "1", photosNoneReason: "x".repeat(301) },
      { photosNoneReason: "Diga por qué en hasta 300 letras." },
    );
    // A photo sent, then «none» marked: refused as the step's, both ways.
    const front = await photo(id, "front");
    await refused(
      { photosNone: "1", photosNoneReason: "Sin luz." },
      {
        [STEP_PROBLEM]:
          "Hay fotos tomadas. Quítelas, o desmarque «No se pudieron tomar fotos».",
      },
    );
    await owner.query("DELETE FROM reception_photos WHERE id = $1", [front]);
    expect(
      landing(
        await saved(id, 7, { photosNone: "1", photosNoneReason: " Sin luz. " }),
      ),
    ).toBe(to(id, 8));
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      photosNoneReason: "Sin luz.",
    });
    // Saved so, a photo is refused until a photo sent unmarked takes the reason's place (the photo's route).
    await expect(photo(id, "front")).rejects.toThrow("reception_photos_both");
    await refused({}, { [STEP_PROBLEM]: expect.any(String) });
    await owner.query(
      "UPDATE receptions SET photos_none_reason = NULL WHERE id = $1",
      [id],
    );
    for (const slot of ["front", "back", "left", "right"])
      await photo(id, slot);
    await refused({}, { [STEP_PROBLEM]: expect.any(String) });
    await photo(id, "dashboard");
    expect(landing(await saved(id, 7, {}))).toBe(to(id, 8));
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      photosNoneReason: null,
      guided: 5,
    });
  });

  it("saves no step while one before it is still to do, whatever the request asks (a page left open, a forged one)", async () => {
    const { id } = await at2();
    const all = {
      odometer: "1000",
      fuel: "1",
      noDamage: "1",
      nothingLeft: "1",
    };
    for (const n of [4, 5, 6])
      expect(await saved(id, n, all)).toMatchObject({
        ok: false,
        error: "Primero anote lo que reporta el cliente, en el paso 3.",
      });
    expect(landing(await saved(id, 3, { reported: "Frenos." }))).toBe(
      to(id, 4),
    );
    for (const n of [5, 6])
      expect(await saved(id, n, all)).toMatchObject({
        ok: false,
        error: "Primero anote el kilometraje y el combustible, en el paso 4.",
      });
    expect(landing(await saved(id, 4, { odometer: "1000", fuel: "1" }))).toBe(
      to(id, 5),
    );
    expect(await saved(id, 6, all)).toMatchObject({
      ok: false,
      error: "Primero anote los daños, en el paso 5.",
    });
    expect(landing(await saved(id, 5, { noDamage: "1" }))).toBe(to(id, 6));
    expect(
      await saved(id, 7, { photosNone: "1", photosNoneReason: "No." }),
    ).toMatchObject({
      ok: false,
      error: "Primero anote las pertenencias, en el paso 6.",
    });
    expect(landing(await saved(id, 6, { nothingLeft: "1" }))).toBe(to(id, 7));
  });
});

describe("moving between the steps (F2-I3)", () => {
  const to = (id: string, n: number) =>
    `/app/recibir?recepcion=${id}&paso=${n}`;
  // A draft with each step to 6 answered: its furthest step is 6.
  async function at6() {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    for (const [n, fields] of [
      [2, {}],
      [3, { reported: "Ruido." }],
      [4, { odometer: "1000", fuel: "2" }],
      [5, { noDamage: "1" }],
      [6, { nothingLeft: "1" }],
    ] as const)
      expect(landing(await saved(id, n, fields))).toBe(to(id, n + 1));
    return id;
  }
  const draft = async (id: string) => (await draftById(shop.ctx.owner, id))!;
  // As the step's page sends it: what it was drawn with (base_), and the step chosen.
  const moved = async (
    id: string,
    step: FormStep,
    fields: Record<string, string>,
    go: Record<string, string>,
  ) => {
    const drawn = valuesOf(await draft(id));
    const base = Object.fromEntries(
      STEP_FIELDS[step].map((f) => [`base_${f}`, drawn[f]]),
    );
    return saved(id, step, { ...base, ...fields, ...go });
  };

  it("saves the step as typed, its answer missing too, and goes to the chosen one; the furthest step stays, and «Seguir» still asks for each", async () => {
    const id = await at6();
    expect(landing(await moved(id, 3, { reported: "" }, { ir: "6" }))).toBe(
      to(id, 6),
    );
    expect(landing(await moved(id, 4, { fuel: "3" }, { ir: "1" }))).toBe(
      to(id, 1),
    );
    expect(landing(await moved(id, 5, {}, { ir: "7" }))).toBe(to(id, 7));
    expect(
      landing(
        await moved(id, 6, { belongingsNote: "Bajo el asiento." }, { ir: "2" }),
      ),
    ).toBe(to(id, 2));
    expect(await draft(id)).toMatchObject({
      step: 6,
      reported: null,
      odometerKm: null,
      fuel: 3,
      damages: null,
      belongings: null,
      belongingsNote: "Bajo el asiento.",
    });
    expect(missingOf(await draft(id)).map((m) => m.n)).toEqual([3, 4, 5, 6]);
    expect(
      await saved(id, 7, { photosNone: "1", photosNoneReason: "Sin cámara." }),
    ).toMatchObject({
      ok: false,
      error: "Primero anote lo que reporta el cliente, en el paso 3.",
    });
  });

  it("a step a move left without its answer: «Seguir» on an earlier step saves and goes to the next, the one left included", async () => {
    const id = await at6();
    await moved(id, 4, { odometer: "", fuel: "" }, { ir: "2" });
    expect(
      landing(
        await saved(id, 2, { broughtBy: "1", broughtByName: "Eva Ñ Trae" }),
      ),
    ).toBe(to(id, 3));
    expect(landing(await saved(id, 3, { reported: "Frenos." }))).toBe(
      to(id, 4),
    );
    expect(await draft(id)).toMatchObject({
      step: 6,
      broughtByName: "Eva Ñ Trae",
      reported: "Frenos.",
      odometerKm: null,
      fuel: null,
    });
    expect(await saved(id, 5, { noDamage: "1" })).toMatchObject({
      ok: false,
      error: "Primero anote el kilometraje y el combustible, en el paso 4.",
    });
  });

  it("saves a step not reached yet, which stays to do; never one past the customer's before it, nor past the next one", async () => {
    as("reception");
    const id = await started((await car()).vehicle);
    expect(
      await moved(id, 3, { reported: "Frenos." }, { ir: "1" }),
    ).toMatchObject({
      ok: false,
      error: "Primero confirme el cliente, en el paso 2.",
    });
    await saved(id, 2, {});
    expect(
      landing(await moved(id, 3, { reported: "Frenos." }, { ir: "2" })),
    ).toBe(to(id, 2));
    expect(await draft(id)).toMatchObject({ step: 2, reported: "Frenos." });
    // The list offers the steps seen and the next one: a step past it is refused, as the database's MB033.
    expect(await moved(id, 5, { noDamage: "1" }, { ir: "3" })).toMatchObject({
      ok: false,
      error: "Ese paso todavía no se puede abrir: siga en orden, con «Seguir».",
    });
    expect(await draft(id)).toMatchObject({ step: 2, damages: null });
  });

  it("keeps the person on the step when what was typed cannot be saved as is, at its field, and says why", async () => {
    const id = await at6();
    const before = await revisionOf(id);
    const why = {
      ir: "No cambió de paso: lo marcado no se puede guardar así. Corríjalo y elija el paso de nuevo.",
      salir:
        "No salió de la recepción: lo marcado no se puede guardar así. Corríjalo, o salga sin guardar.",
    };
    for (const [go, says] of [
      [{ ir: "8" }, why.ir],
      [{ salir: "1" }, why.salir],
    ] as const) {
      expect(
        await moved(id, 3, { reported: "x".repeat(2001) }, go),
      ).toMatchObject({
        ok: false,
        error: says,
        fieldErrors: { reported: expect.any(String), [MOVE_PROBLEM]: says },
      });
      expect(
        await moved(id, 2, { broughtBy: "1", broughtByPhone: "88881234" }, go),
      ).toMatchObject({
        ok: false,
        fieldErrors: {
          broughtByName: expect.any(String),
          [MOVE_PROBLEM]: says,
        },
      });
      expect(
        await moved(id, 6, { item_other: "1", otherText: " " }, go),
      ).toMatchObject({
        ok: false,
        fieldErrors: { otherText: expect.any(String), [MOVE_PROBLEM]: says },
      });
      expect(
        await moved(id, 7, { photosNone: "1", photosNoneReason: "" }, go),
      ).toMatchObject({
        ok: false,
        fieldErrors: {
          photosNoneReason: expect.any(String),
          [MOVE_PROBLEM]: says,
        },
      });
    }
    expect(await revisionOf(id)).toBe(before);
  });

  it("writes nothing when nothing changed: the same revision, nothing for the others to hear", async () => {
    const id = await at6();
    const before = await revisionOf(id);
    expect(
      landing(await moved(id, 3, { reported: " Ruido. " }, { ir: "5" })),
    ).toBe(to(id, 5));
    expect(
      await moved(id, 4, { odometer: "1 000", fuel: "2" }, { salir: "1" }),
    ).toMatchObject({ ok: true });
    // The lists too: the damages and the belongings as drawn.
    expect(
      landing(
        await moved(id, 5, { drawing: "car", noDamage: "1" }, { ir: "6" }),
      ),
    ).toBe(to(id, 6));
    expect(landing(await moved(id, 6, { nothingLeft: "1" }, { ir: "5" }))).toBe(
      to(id, 5),
    );
    expect(await revisionOf(id)).toBe(before);
    // A change in a list is written.
    expect(
      landing(
        await moved(
          id,
          5,
          { drawing: "car", "kind_hood-dent": "1" },
          { ir: "6" },
        ),
      ),
    ).toBe(to(id, 6));
    expect(await draft(id)).toMatchObject({
      damages: [{ zone: "hood", kinds: ["dent"] }],
    });
  });

  it("«Guardar y salir»: saved as a move, answered in place for the page to leave", async () => {
    const id = await at6();
    expect(await moved(id, 3, { reported: "" }, { salir: "1" })).toMatchObject({
      ok: true,
    });
    expect(await draft(id)).toMatchObject({ step: 6, reported: null });
  });

  it("goes over another step's save meanwhile, with or without scripts; another save of its own step is the conflict", async () => {
    const id = await at6();
    for (const scripts of [true, false]) {
      fake.scripts = scripts;
      const page = await draft(id);
      await saved(id, 4, {
        odometer: String(2000 + Number(scripts)),
        fuel: "1",
      });
      expect(
        landing(
          await saved(id, 3, {
            revision: String(page.revision),
            base_reported: valuesOf(page).reported,
            reported: `Frenos ${scripts}.`,
            ir: "8",
          }),
        ),
      ).toBe(to(id, 8));
      const again = await draft(id);
      expect(again.reported).toBe(`Frenos ${scripts}.`);
      await saved(id, 3, { reported: "Lo de la otra persona." });
      const answer = await saved(id, 3, {
        revision: String(again.revision),
        base_reported: valuesOf(again).reported,
        reported: "Lo mío.",
        ir: "8",
      });
      if (scripts)
        expect(answer).toMatchObject({ ok: false, rowChanged: true });
      else expect(landing(answer)).toBe(`${to(id, 3)}&conflicto=1`);
      expect((await draft(id)).reported).toBe("Lo de la otra persona.");
    }
  });

  // «Guardar lo mío» as the comparison sends it: over the save it showed (base_), on the step or going where the person chose.
  const mineOver = (
    id: string,
    shown: Awaited<ReturnType<typeof draft>>,
    fields: Record<string, string>,
  ) =>
    saved(id, 3, {
      revision: String(shown.revision),
      base_reported: valuesOf(shown).reported,
      replace: "1",
      stay: "1",
      ...fields,
    });
  const trail = async (vehicleId: string) =>
    (
      await owner.query(
        "SELECT detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced' ORDER BY seq",
        [vehicleId],
      )
    ).rows.map((r) => r.detail);

  it("«Guardar lo mío» saves at once though another step was saved while the two were compared, with or without scripts, from «Seguir» or a move (DANOS4)", async () => {
    const id = await at6();
    for (const scripts of [true, false])
      for (const go of [{}, { ir: "8" }, { salir: "1" }] as Record<
        string,
        string
      >[]) {
        fake.scripts = scripts;
        as("admin");
        await saved(id, 3, { reported: "Lo de la otra persona." });
        const shown = await draft(id);
        const before = await trail(shown.vehicle.id);
        // The comparison is open: another step is saved, twice.
        await saved(id, 4, { odometer: "3000", fuel: "1" });
        await saved(id, 6, { nothingLeft: "1", belongingsNote: "Nada." });
        const mine = `Lo mío: ${scripts} ${Object.keys(go)}.`;
        as("reception");
        const answer = await mineOver(id, shown, { reported: mine, ...go });
        if (go.ir) expect(landing(answer)).toBe(to(id, 8));
        else if (scripts) expect(answer).toMatchObject({ ok: true });
        else if (!go.salir)
          expect(landing(answer)).toBe(`${to(id, 3)}&aviso=recepcion-lo-suyo`);
        const now = await draft(id);
        expect(now.reported).toBe(mine);
        // What was saved meanwhile stays.
        expect(now).toMatchObject({ odometerKm: 3000, fuel: 1 });
        expect(await trail(shown.vehicle.id)).toEqual([...before, "reported"]);
      }
  });

  it("«Guardar lo mío» saves though a third save lands between its read and its write", async () => {
    const id = await at6();
    await saved(id, 3, { reported: "Lo de la otra persona." });
    const shown = await draft(id);
    await saved(id, 4, { odometer: "3000", fuel: "1" });
    fake.between = () => saved(id, 6, { nothingLeft: "1" });
    expect(await mineOver(id, shown, { reported: "Lo mío." })).toMatchObject({
      ok: true,
    });
    expect(fake.between).toBeNull();
    expect((await draft(id)).reported).toBe("Lo mío.");
  });

  it("«Guardar lo mío» never goes over a save of its own step the comparison did not show, nor from a page that does not say what it showed", async () => {
    const id = await at6();
    await saved(id, 3, { reported: "Lo de la otra persona." });
    const shown = await draft(id);
    await saved(id, 3, { reported: "Lo segundo de la otra." });
    expect(await mineOver(id, shown, { reported: "Lo mío." })).toMatchObject({
      ok: false,
      rowChanged: true,
    });
    const again = await draft(id);
    expect(again.reported).toBe("Lo segundo de la otra.");
    await saved(id, 4, { odometer: "3000", fuel: "1" });
    expect(
      await saved(id, 3, {
        revision: String(again.revision),
        reported: "Lo mío.",
        replace: "1",
        stay: "1",
      }),
    ).toMatchObject({ ok: false, rowChanged: true });
    expect((await draft(id)).reported).toBe("Lo segundo de la otra.");
  });
});

describe("the damages' step (F2-G)", () => {
  const hood = { zone: "hood", kinds: ["dent"], note: "abajo" };

  it("keeps the marks of the vehicle's drawing, or «Sin daños visibles», and goes on to the belongings", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    // The customer's step comes first, as for every later one (R8).
    expect(await saved(id, 5, { noDamage: "1" })).toMatchObject({
      ok: false,
      error: "Primero confirme el cliente, en el paso 2.",
    });
    await through(id, 4);
    expect(
      landing(
        await saved(id, 5, {
          "kind_hood-dent": "1",
          note_hood: "  abajo ",
          "kind_left_mirror-broken": "1",
          // A pickup's zone is none of a car's: left out.
          "kind_bed-scratch": "1",
        }),
      ),
    ).toBe(`/app/recibir?recepcion=${id}&paso=6`);
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 5,
      drawing: "car",
      damages: [hood, { zone: "left_mirror", kinds: ["broken"] }],
      damagesLeft: 0,
    });
    await saved(id, 5, { noDamage: "1" });
    expect((await draftById(shop.ctx.owner, id))?.damages).toEqual([]);
  });

  it("is required (R8, F2-G2): nothing marked and no «Sin daños visibles» is refused as the step's own rule (F2-I2), and no later step saves before it", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    const missing = {
      ok: false,
      fieldErrors: {
        [STEP_PROBLEM]:
          "Marque al menos un daño, o marque «Sin daños visibles».",
      },
    };
    expect(await saved(id, 5, {})).toMatchObject(missing);
    // A zone the drawing lacks is nothing marked.
    expect(await saved(id, 5, { "kind_bed-dent": "1" })).toMatchObject(missing);
    expect(await saved(id, 6, { item_jack: "1" })).toMatchObject({
      ok: false,
      error: "Primero anote los daños, en el paso 5.",
    });
    expect(
      (
        await owner.query(
          "SELECT step, damage_drawing, damages, belongings FROM receptions WHERE id = $1",
          [id],
        )
      ).rows,
    ).toEqual([
      { step: 4, damage_drawing: null, damages: null, belongings: null },
    ]);
    await saved(id, 5, { "kind_hood-dent": "1" });
    // Recorded, it is never emptied again.
    expect(await saved(id, 5, {})).toMatchObject(missing);
    expect((await draftById(shop.ctx.owner, id))?.damages).toEqual([
      { zone: "hood", kinds: ["dent"] },
    ]);
  });

  it("takes several damages on a part, and refuses, at the part, one it does not have", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    expect(
      await saved(id, 5, {
        "kind_roof-dent": "1",
        "kind_roof-flat": "1",
        "kind_left_front_wheel-dent": "1",
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        kind_roof: "Techo: elija los daños que esta parte ofrece.",
        kind_left_front_wheel:
          "Llanta delantera izquierda: elija los daños que esta parte ofrece.",
      },
    });
    expect((await draftById(shop.ctx.owner, id))?.damages).toBeNull();
    await saved(id, 5, {
      "kind_roof-dent": "1",
      "kind_roof-scratch": "1",
      note_roof: "atrás",
      "kind_left_front_wheel-flat": "1",
      "kind_left_front_wheel-rim_scratch": "1",
      "kind_right_headlight-dull": "1",
    });
    expect((await draftById(shop.ctx.owner, id))?.damages).toEqual([
      { zone: "roof", kinds: ["scratch", "dent"], note: "atrás" },
      { zone: "left_front_wheel", kinds: ["flat", "rim_scratch"] },
      { zone: "right_headlight", kinds: ["dull"] },
    ]);
  });

  it.each([
    ["heavy_truck", "truck", "cargo", "other", "rust"],
    ["tractor_unit", "tractor", "chassis", "scratch", "worn"],
    ["bus", "bus", "windshield", "dent", "chipped"],
    ["motorcycle", "motorcycle", "seat", "broken", "torn"],
    ["quad", "quad", "front_rack", "dent", "bent"],
    ["other", "other", "lights", "other", "dull"],
  ])(
    "on a %s's drawing (%s), «%s» refuses «%s», which it no longer offers, and takes «%s»",
    async (type, drawing, zone, gone, own) => {
      const c = await car();
      as("reception");
      const id = await started(c.vehicle);
      await through(id, 4);
      await owner.query("UPDATE vehicles SET type = $2 WHERE id = $1", [
        c.vehicle,
        type,
      ]);
      expect(
        await saved(id, 5, { drawing, [`kind_${zone}-${gone}`]: "1" }),
      ).toMatchObject({
        ok: false,
        fieldErrors: {
          [`kind_${zone}`]: expect.stringContaining(
            "elija los daños que esta parte ofrece.",
          ),
        },
      });
      expect((await draftById(shop.ctx.owner, id))?.damages).toBeNull();
      await saved(id, 5, { drawing, [`kind_${zone}-${own}`]: "1" });
      expect((await draftById(shop.ctx.owner, id))?.damages).toEqual([
        { zone, kinds: [own] },
      ]);
    },
  );

  it("a mark of before DANOS3 stays through another's save, though its part no longer offers its damage", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    await saved(id, 5, { noDamage: "1" });
    await markedBefore(owner, id, [
      { zone: "roof", kind: "other", note: "Hundido" },
    ]);
    const now = (await draftById(shop.ctx.owner, id))?.damages;
    expect(now).toEqual([{ zone: "roof", kinds: ["other"], note: "Hundido" }]);
    expect(await saved(id, 5, { "kind_hood-other": "1" })).toMatchObject({
      ok: false,
      fieldErrors: { kind_hood: expect.any(String) },
    });
    await saved(id, 5, {
      "kind_roof-other": "1",
      note_roof: "Hundido",
      "kind_hood-rust": "1",
    });
    expect((await draftById(shop.ctx.owner, id))?.damages).toEqual([
      { zone: "hood", kinds: ["rust"] },
      { zone: "roof", kinds: ["other"], note: "Hundido" },
    ]);
  });

  it("is required on the drawing the vehicle has now: marks none of which fits a changed type are nothing recorded, and step 6 waits", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    await saved(id, 5, { "kind_trunk-dent": "1", "kind_hood-scratch": "1" });
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      c.vehicle,
    ]);
    // The hood is a pickup's too: one mark that fits is a record.
    expect(landing(await saved(id, 6, { item_jack: "1" }))).toBe(
      `/app/recibir?recepcion=${id}&paso=7`,
    );
    await owner.query("UPDATE vehicles SET type = 'motorcycle' WHERE id = $1", [
      c.vehicle,
    ]);
    expect((await draftById(shop.ctx.owner, id))?.damages).toBeNull();
    expect(await saved(id, 6, { item_tools: "1" })).toMatchObject({
      ok: false,
      error: "Primero anote los daños, en el paso 5.",
    });
    expect((await draftById(shop.ctx.owner, id))?.belongings).toEqual([
      { item: "jack" },
    ]);
    await saved(id, 5, { drawing: "motorcycle", "kind_tank-dent": "1" });
    expect(landing(await saved(id, 6, { item_tools: "1" }))).toBe(
      `/app/recibir?recepcion=${id}&paso=7`,
    );
  });

  it("answers in words a vehicle's type changed between its read and its write: the database's refusal, never an unhandled error", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    const held = await owner.connect();
    try {
      await held.query("BEGIN");
      await held.query("SELECT 1 FROM receptions WHERE id = $1 FOR UPDATE", [
        id,
      ]);
      const pid = (await held.query("SELECT pg_backend_pid() AS pid")).rows[0]
        .pid;
      // The save reads the car's type, then waits on the row: the type changes under it.
      const meanwhile = saved(id, 5, { "kind_trunk-scratch": "1" });
      for (let i = 0; i < 100; i++) {
        const { rows } = await owner.query(
          "SELECT 1 FROM pg_locks WHERE NOT granted AND $1 = ANY (pg_blocking_pids(pid))",
          [pid],
        );
        if (rows.length) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await held.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
        c.vehicle,
      ]);
      await held.query("COMMIT");
      expect(await meanwhile).toMatchObject({
        ok: false,
        changed: true,
        tone: "warning",
        error: expect.stringContaining("El tipo del vehículo cambió"),
      });
    } finally {
      await held.query("ROLLBACK").catch(() => {});
      held.release();
    }
    expect((await draftById(shop.ctx.owner, id))?.damages).toBeNull();
  });

  // What a part offers follows what is saved: someone else's save is answered first.
  it("says that someone else saved, never that a damage is not offered, on a page left behind with a mark of before", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    await markedBefore(owner, id, [
      { zone: "windshield", kind: "other", note: "Sin empaque" },
    ]);
    const shown = String(await revisionOf(id));
    await saved(id, 5, { "kind_hood-dent": "1" });
    const typed = {
      revision: shown,
      "kind_windshield-other": "1",
      note_windshield: "Sin empaque",
      "kind_hood-rust": "1",
    };
    for (const by of [{}, { ir: "3" }] as Record<string, string>[])
      expect(await saved(id, 5, { ...typed, ...by })).toMatchObject({
        ok: false,
        rowChanged: true,
      });
    // A move from it with nothing typed writes nothing, and says nothing (F2-I3).
    const now = await revisionOf(id);
    expect(
      landing(
        await saved(id, 5, {
          revision: shown,
          "kind_windshield-other": "1",
          note_windshield: "Sin empaque",
          base_damages: damagesText([
            { zone: "windshield", kinds: ["other"], note: "Sin empaque" },
          ]),
          ir: "4",
        }),
      ),
    ).toBe(`/app/recibir?recepcion=${id}&paso=4`);
    expect(await revisionOf(id)).toBe(now);
    // A note without its damage is typed: said, never left behind.
    expect(
      await saved(id, 5, {
        revision: shown,
        "kind_windshield-other": "1",
        note_windshield: "Sin empaque",
        note_hood: "Junto a la insignia",
        base_damages: damagesText([
          { zone: "windshield", kinds: ["other"], note: "Sin empaque" },
        ]),
        ir: "4",
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        kind_hood: "Capó: elija qué daño tiene, o borre la nota.",
      },
    });
    // «Guardar lo mío» over it: the part no longer has it, and its problem names the part.
    expect(
      await saved(id, 5, {
        ...typed,
        revision: String(await revisionOf(id)),
        replace: "1",
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        kind_windshield: "Parabrisas: elija los daños que esta parte ofrece.",
      },
    });
  });

  it("says at its field a note without its kind, a note too long, a kind that is none, and marks with «Sin daños visibles»", async () => {
    const c = await car();
    as("admin");
    const id = await started(c.vehicle);
    await through(id, 4);
    expect(
      await saved(id, 5, {
        note_roof: "hundido",
        "kind_hood-dent": "1",
        note_hood: "x".repeat(201),
        "kind_trunk-burnt": "1",
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        kind_roof: expect.stringContaining("borre la nota"),
        note_hood: expect.stringContaining("200"),
        kind_trunk: expect.any(String),
      },
    });
    expect(
      await saved(id, 5, { noDamage: "1", "kind_hood-dent": "1" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        [STEP_PROBLEM]: expect.stringContaining("Sin daños visibles"),
      },
    });
    expect((await draftById(shop.ctx.owner, id))?.damages).toBeNull();
  });

  it("shows the marks on the drawing of the vehicle's type now: those it lacks are left out, and counted", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    await saved(id, 5, { "kind_hood-dent": "1", "kind_trunk-scratch": "1" });
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      c.vehicle,
    ]);
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      drawing: "pickup",
      damages: [{ zone: "hood", kinds: ["dent"] }],
      damagesLeft: 1,
    });
    // A page still showing the car's drawing saves nothing: its marks would be left out without a word.
    expect(
      await saved(id, 5, { "kind_hood-dent": "1", "kind_trunk-scratch": "1" }),
    ).toMatchObject({
      ok: false,
      changed: true,
      error: expect.stringContaining("El tipo del vehículo cambió"),
    });
    expect(
      (
        await owner.query(
          "SELECT damage_drawing FROM receptions WHERE id = $1",
          [id],
        )
      ).rows,
    ).toEqual([{ damage_drawing: "car" }]);
    // Saved as shown, they are the pickup's.
    await saved(id, 5, {
      drawing: "pickup",
      "kind_hood-dent": "1",
      "kind_bed-dent": "1",
    });
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      damages: [
        { zone: "hood", kinds: ["dent"] },
        { zone: "bed", kinds: ["dent"] },
      ],
      damagesLeft: 0,
    });
  });

  it("records nothing, not «Sin daños visibles», when no saved mark is on the new drawing", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    await saved(id, 5, { "kind_trunk-scratch": "1" });
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      c.vehicle,
    ]);
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      drawing: "pickup",
      damages: null,
      damagesLeft: 1,
    });
  });

  it("is reception's: a mechanic is refused, and another shop's draft is not there", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    as("mechanic");
    expect(await saved(id, 5, { "kind_hood-dent": "1" })).toMatchObject({
      ok: false,
    });
    as("owner", other);
    const answer = await saveStepAction(
      form(
        {
          receptionId: id,
          step: "5",
          revision: String(await revisionOf(id)),
          "kind_hood-dent": "1",
        },
        other,
      ),
    ).catch((e: unknown) => e);
    expect(answer).toMatchObject({ ok: false });
    expect(await draftById(other.ctx.owner, id)).toBeNull();
    expect((await draftById(shop.ctx.owner, id))?.damages).toBeNull();
  });

  it("without scripts, a save that meets another's keeps what was marked for the conflict's page; another step's save is no conflict", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await through(id, 4);
    fake.scripts = false;
    const stale = String(await revisionOf(id));
    // Another step saved meanwhile: this one is as the page drew it, and saves over the newer revision.
    await saved(id, 4, { odometer: "2000", fuel: "3" });
    const sent = (fields: Record<string, string>) =>
      saveStepAction(
        form({
          receptionId: id,
          step: "5",
          revision: stale,
          drawing: "car",
          ...fields,
        }),
      ).catch((e: unknown) => e);
    expect(
      landing(await sent({ base_damages: "", "kind_hood-dent": "1" })),
    ).toBe(`/app/recibir?recepcion=${id}&paso=6`);
    expect((await draftById(shop.ctx.owner, id))?.damages).toEqual([
      { zone: "hood", kinds: ["dent"] },
    ]);
    // This step saved meanwhile: the choice, with what was marked kept on the server.
    expect(
      landing(
        await sent({
          base_damages: "",
          "kind_roof-scratch": "1",
          note_roof: "largo",
        }),
      ),
    ).toBe(`/app/recibir?recepcion=${id}&paso=5&conflicto=1`);
    expect(await conflictOf(shop.ctx.reception, id)).toEqual({
      step: 5,
      typed: {
        damages: '[{"zone":"roof","kinds":["scratch"],"note":"largo"}]',
      },
    });
    // A note with no damage chosen is no mark, and is kept beside them; alone too.
    await sent({
      base_damages: "",
      "kind_roof-scratch": "1",
      note_roof: "largo",
      note_door_fl: " Junto a la manija ",
    });
    expect(await conflictOf(shop.ctx.reception, id)).toEqual({
      step: 5,
      typed: {
        damages: '[{"zone":"roof","kinds":["scratch"],"note":"largo"}]',
      },
      notes: { note_door_fl: "Junto a la manija" },
    });
    await sent({ base_damages: "", note_door_fl: "Junto a la manija" });
    expect(await conflictOf(shop.ctx.reception, id)).toEqual({
      step: 5,
      typed: { damages: "" },
      notes: { note_door_fl: "Junto a la manija" },
    });
    expect((await draftById(shop.ctx.owner, id))?.damages).toEqual([
      { zone: "hood", kinds: ["dent"] },
    ]);
  });
});

describe("the belongings' step (F2-G2)", () => {
  // A draft past the damages' step, which comes first (R8).
  async function past5(role: Role = "reception") {
    const c = await car();
    as(role);
    const id = await started(c.vehicle);
    await through(id, 5);
    return { ...c, id };
  }

  it("keeps each item, how many, the person's own words and the note, and goes on to receiving", async () => {
    const { id } = await past5();
    expect(
      landing(
        await saved(id, 6, {
          item_spare_tire: "1",
          qty_spare_tire: "2",
          item_documents: "1",
          item_child_seat: "1",
          item_other: "1",
          otherText: "  Lentes de sol ",
          belongingsNote: " La gata no está ",
        }),
      ),
    ).toBe(`/app/recibir?recepcion=${id}&paso=7`);
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 6,
      belongings: [
        { item: "spare_tire", qty: 2 },
        { item: "documents" },
        { item: "child_seat", qty: 1 },
        { item: "other", text: "Lentes de sol" },
      ],
      belongingsNote: "La gata no está",
    });
    // Changed and taken out: the list is what the step shows, each time.
    await saved(id, 6, { item_spare_tire: "1", qty_spare_tire: "1" });
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      belongings: [{ item: "spare_tire", qty: 1 }],
      belongingsNote: null,
    });
  });

  it("is «No deja nada», never with items; «Otro» left empty is no item (R8, F2-H3)", async () => {
    const { id } = await past5();
    expect(
      landing(
        await saved(id, 6, { nothingLeft: "1", belongingsNote: "Sacó todo" }),
      ),
    ).toBe(`/app/recibir?recepcion=${id}&paso=7`);
    expect(await draftById(shop.ctx.owner, id)).toMatchObject({
      step: 6,
      belongings: [],
      belongingsNote: "Sacó todo",
    });
    expect(
      await saved(id, 6, { nothingLeft: "1", item_jack: "1" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        [STEP_PROBLEM]:
          "Hay pertenencias marcadas. Quítelas, o desmarque «No deja nada».",
      },
    });
    expect((await draftById(shop.ctx.owner, id))?.belongings).toEqual([]);
    // «Otro» chosen alone and left empty is no item, and holds «No deja nada» on screen: its words are asked for.
    expect(
      await saved(id, 6, { item_other: "1", otherText: " " }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { otherText: "Escriba qué más deja, o quite «Otro»." },
    });
    expect((await draftById(shop.ctx.owner, id))?.belongings).toEqual([]);
  });

  it("says at its field a count out of 1 to 9, and words or a note too long", async () => {
    const { id } = await past5("admin");
    expect(
      await saved(id, 6, {
        item_child_seat: "1",
        qty_child_seat: "12",
        item_other: "1",
        otherText: "x".repeat(201),
        belongingsNote: "x".repeat(301),
      }),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        qty_child_seat: expect.stringContaining("de 1 a 9"),
        otherText: expect.stringContaining("200"),
        belongingsNote: expect.stringContaining("300"),
      },
    });
    expect((await draftById(shop.ctx.owner, id))?.belongings).toBeNull();
  });

  it("is reception's: a mechanic is refused, and another shop's draft is not there", async () => {
    const { id } = await past5();
    as("mechanic");
    expect(await saved(id, 6, { item_jack: "1" })).toMatchObject({
      ok: false,
    });
    as("owner", other);
    const answer = await saveStepAction(
      form(
        {
          receptionId: id,
          step: "6",
          revision: String(await revisionOf(id)),
          item_jack: "1",
        },
        other,
      ),
    ).catch((e: unknown) => e);
    expect(answer).toMatchObject({ ok: false });
    expect((await draftById(shop.ctx.owner, id))?.belongings).toBeNull();
  });

  it("without scripts, a save that meets another's keeps the list and the note for the conflict's page; another step's save is no conflict", async () => {
    const { id } = await past5();
    fake.scripts = false;
    const stale = String(await revisionOf(id));
    await saved(id, 4, { odometer: "2000", fuel: "3" });
    const sent = (fields: Record<string, string>) =>
      saveStepAction(
        form({
          receptionId: id,
          step: "6",
          revision: stale,
          base_belongings: "",
          base_belongingsNote: "",
          ...fields,
        }),
      ).catch((e: unknown) => e);
    expect(landing(await sent({ item_jack: "1" }))).toBe(
      `/app/recibir?recepcion=${id}&paso=7`,
    );
    expect(
      landing(
        await sent({
          item_tools: "1",
          item_other: "1",
          otherText: "Paraguas",
          belongingsNote: "En la cajuela",
        }),
      ),
    ).toBe(`/app/recibir?recepcion=${id}&paso=6&conflicto=1`);
    expect(await conflictOf(shop.ctx.reception, id)).toEqual({
      step: 6,
      typed: {
        belongings: '[{"item":"tools"},{"item":"other","text":"Paraguas"}]',
        belongingsNote: "En la cajuela",
      },
    });
    expect((await draftById(shop.ctx.owner, id))?.belongings).toEqual([
      { item: "jack" },
    ]);
  });
});

describe("discarding", () => {
  it("takes the draft the page showed, not one changed since, and the trail says who", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await saved(id, 2, {});
    const shown = String(await revisionOf(id));
    await saved(id, 3, { reported: "Frenos." });
    as("admin");
    expect(
      await discardDraftAction(form({ receptionId: id, revision: shown })),
    ).toMatchObject({ ok: false, rowChanged: true });
    expect(
      await discardDraftAction(
        form({ receptionId: id, revision: String(await revisionOf(id)) }),
      ),
    ).toMatchObject({ ok: true });
    expect(await revisionOf(id)).toBeUndefined();
    // Who discarded it is the shop's record's (Equipo's Historial), not the vehicle's history (F2-H3).
    const record = await owner.query(
      "SELECT action, actor_id FROM membership_events WHERE vehicle_id = $1 ORDER BY seq",
      [c.vehicle],
    );
    expect(record.rows).toEqual([
      { action: "reception.discarded", actor_id: shop.ctx.admin.profileId },
    ]);
    const trail = await owner.query(
      "SELECT action FROM customer_events WHERE vehicle_id = $1 AND action LIKE 'reception.%'",
      [c.vehicle],
    );
    expect(trail.rows).toEqual([]);
  });
});

describe("starting again with what was typed (F2-F3)", () => {
  const restart = (vehicleId: string, step: string, s = shop) =>
    restartReceptionAction(form({ vehicleId, step }, s));

  it("a new draft of the vehicle, at the customer's step at most: the report is required next, and the text never goes through the server (F2-H3)", async () => {
    const c = await car();
    as("owner");
    const answer = await restart(c.vehicle, "4");
    expect(answer).toMatchObject({ ok: true, data: { step: 2 } });
    for (const step of ["3", "5", "6"])
      expect(await restart((await car()).vehicle, step)).toMatchObject({
        ok: true,
        data: { step: 2 },
      });
    const id = answer.ok ? answer.data.id : "";
    const { rows } = await owner.query(
      "SELECT status, step, reported, odometer_km FROM receptions WHERE id = $1",
      [id],
    );
    expect(rows).toEqual([
      { status: "draft", step: 2, reported: null, odometer_km: null },
    ]);
  });

  it("another draft open since is refused as a warning, never written over; a mechanic and another shop's vehicle are refused", async () => {
    const c = await car();
    as("reception");
    const open = await started(c.vehicle);
    await saved(open, 2, {});
    await saved(open, 3, { reported: "Lo de la otra persona." });
    expect(await restart(c.vehicle, "3")).toMatchObject({
      ok: false,
      tone: "warning",
      error:
        "Ya hay otra recepción de este vehículo en curso: siga en esa, desde «En curso» en la pizarra.",
    });
    expect(
      (
        await owner.query("SELECT reported FROM receptions WHERE id = $1", [
          open,
        ])
      ).rows[0].reported,
    ).toBe("Lo de la otra persona.");
    as("mechanic");
    expect(await restart(c.vehicle, "3")).toMatchObject({ ok: false });
    const theirs = await car("Otro Ñ Taller", other);
    as("reception");
    expect(await restart(theirs.vehicle, "3")).toMatchObject({
      ok: false,
      error: "Ese vehículo ya no está en el taller.",
    });
  });

  it("the same page's token, refused while another draft was open, starts one once that draft is gone (F2-F4)", async () => {
    const c = await car();
    as("reception");
    const open = await started(c.vehicle);
    const formToken = newFormToken();
    const again = () =>
      restartReceptionAction(
        form({ vehicleId: c.vehicle, step: "3", formToken }),
      );
    expect(await again()).toMatchObject({ ok: false, tone: "warning" });
    as("admin");
    await discardDraftAction(
      form({ receptionId: open, revision: String(await revisionOf(open)) }),
    );
    as("reception");
    const answer = await again();
    expect(answer).toMatchObject({ ok: true, data: { step: 2 } });
    expect(answer.ok && answer.data.id).not.toBe(open);
  });

  it("an erased owner's vehicle starts at step 2, where the owner is changed first", async () => {
    const c = await car();
    await eraseCustomer(shop.ctx.owner, c.customer);
    as("reception");
    expect(await restart(c.vehicle, "4")).toMatchObject({
      ok: true,
      data: { step: 1 },
    });
  });

  it("says why a reception is no longer a draft: received, or discarded", async () => {
    const c = await car();
    as("reception");
    const id = await started(c.vehicle);
    await receiveAsOwner(owner, "id = $1", [id], { set: "damages = '[]'" });
    expect(await goneAs(shop.ctx.reception, id)).toBe("received");
    expect(await goneAs(shop.ctx.reception, crypto.randomUUID())).toBe(
      "discarded",
    );
    expect(await goneAs(other.ctx.reception, id)).toBe("discarded");
  });
});

describe("the plate at step 1", () => {
  it("is found however it was typed, with its owner, their phone and its open draft", async () => {
    const c = await car("Carla Ñ Placa");
    as("reception");
    const id = await started(c.vehicle);
    const typed = `${c.plate.slice(0, 2).toLowerCase()} - ${c.plate.slice(2)}`;
    const found = await findPlate(shop.ctx.reception, typed);
    const { rows } = await owner.query(
      "SELECT phone FROM customers WHERE id = $1",
      [c.customer],
    );
    expect(found.exact).toMatchObject({
      vehicle: { id: c.vehicle, plate: c.plate },
      owner: {
        id: c.customer,
        name: "Carla Ñ Placa",
        erased: false,
        phone: rows[0].phone,
      },
      lastVisit: null,
      lastKm: null,
      draft: { id, step: 1, by: expect.any(String) },
    });
  });

  it("finds an erased customer's vehicle, which Clientes' search leaves out", async () => {
    const c = await car("Dora Ñ Borrada");
    await eraseCustomer(shop.ctx.owner, c.customer);
    const found = await findPlate(shop.ctx.admin, c.plate);
    expect(found.exact?.owner).toEqual({
      id: c.customer,
      name: null,
      kind: "person",
      erased: true,
      phone: null,
    });
  });

  it("offers the plates that start so, and a new one when none is it", async () => {
    const c = await car();
    const found = await findPlate(shop.ctx.reception, c.plate.slice(0, 5));
    expect(found.exact).toBeNull();
    expect(found.near.map((n) => n.vehicle.id)).toContain(c.vehicle);
    expect(found.plate).toBe(c.plate.slice(0, 5));
  });

  it("shows the last visit and the last reading, from received receptions only", async () => {
    const c = await car();
    as("reception");
    const first = await started(c.vehicle);
    await through(first, 3);
    await saved(first, 4, { odometer: "45300", fuel: "2" });
    await receiveAsOwner(owner, "id = $1", [first], { set: "damages = '[]'" });
    await delivered({ vehicle: c.vehicle });
    const second = await started(c.vehicle);
    await saved(second, 2, {});
    await saved(second, 3, { reported: "Ruido." });
    await receiveAsOwner(owner, "id = $1", [second], { set: "damages = '[]'" });
    const found = await findPlate(shop.ctx.reception, c.plate);
    expect(found.exact).toMatchObject({
      lastVisit: { reported: "Ruido." },
      lastKm: { km: 45_300 },
      draft: null,
    });
  });

  it("is reception's: a mechanic is refused, and no other shop's vehicle is found", async () => {
    const c = await car();
    await expect(findPlate(shop.ctx.mechanic, c.plate)).rejects.toThrow();
    const found = await findPlate(other.ctx.owner, c.plate);
    expect(found).toMatchObject({ exact: null, near: [] });
  });
});

describe("in progress", () => {
  it("lists this shop's drafts, the latest change first", async () => {
    const a = await car();
    const b = await car();
    as("reception");
    const first = await started(a.vehicle);
    const second = await started(b.vehicle);
    const ids = (await draftsInProgress(shop.ctx.admin)).map((d) => d.id);
    expect(ids.indexOf(second)).toBeLessThan(ids.indexOf(first));
    expect(
      (await draftsInProgress(other.ctx.owner)).map((d) => d.id),
    ).not.toContain(first);
    await expect(draftsInProgress(shop.ctx.mechanic)).rejects.toThrow();
  });

  it("counts this shop's drafts for «Recibir», and none for a mechanic (F2-F5)", async () => {
    const before = await draftCount(shop.ctx.owner);
    const elsewhere = await draftCount(other.ctx.owner);
    as("reception");
    const id = await started((await car()).vehicle);
    expect(await draftCount(shop.ctx.reception)).toBe(before + 1);
    expect(await draftCount(other.ctx.owner)).toBe(elsewhere);
    expect(await draftCount(shop.ctx.mechanic)).toBe(0);
    await owner.query("DELETE FROM receptions WHERE id = $1", [id]);
    expect(await draftCount(shop.ctx.admin)).toBe(before);
  });
});

describe("the daily job", () => {
  it("deletes the drafts untouched for 7 days, and only those", async () => {
    const old = await car();
    const fresh = await car();
    as("reception");
    const gone = await started(old.vehicle);
    const kept = await started(fresh.vehicle);
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
      await c.query(
        "UPDATE receptions SET updated_at = now() - interval '8 days' WHERE id = $1",
        [gone],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect(await deleteStaleDrafts()).toBeGreaterThanOrEqual(1);
    expect(await revisionOf(gone)).toBeUndefined();
    expect(await revisionOf(kept)).toBe(1);
  });
});

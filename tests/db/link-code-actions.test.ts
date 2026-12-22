import { randomInt } from "node:crypto";
import pg from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { teamShop } from "./support/team";

// The link's code through its actions (F2-J4): sent, confirmed, left; refused by the provider; never the code, the tokens or the address in the logs, Sentry or PostHog.

const fake = vi.hoisted(() => ({
  ip: "203.0.113.9",
  jar: new Map<string, string>(),
  sentry: [] as unknown[],
  tracked: [] as unknown[],
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ "x-forwarded-for": fake.ip, "next-action": "test" }),
  cookies: async () => ({
    get: (name: string) =>
      fake.jar.has(name) ? { name, value: fake.jar.get(name) } : undefined,
    set: (c: { name: string; value: string }) => fake.jar.set(c.name, c.value),
    delete: (c: { name: string }) => fake.jar.delete(c.name),
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  cacheLife: () => {},
}));
vi.mock("@sentry/nextjs", async (actual) => ({
  ...(await actual<typeof import("@sentry/nextjs")>()),
  captureMessage: (...a: unknown[]) => fake.sentry.push(a),
  captureException: (...a: unknown[]) => fake.sentry.push(a),
}));
vi.mock("@/server/analytics", () => ({
  track: async (...a: unknown[]) => void fake.tracked.push(a),
}));

const { confirmLinkCodeAction, leaveLinkAction, sendLinkCodeAction } =
  await import("@/app/r/[token]/actions");
const { createCustomer } = await import("@/server/modules/customers/customers");
const { createVehicle } = await import("@/server/modules/customers/vehicles");
const {
  draftById,
  receiveReception,
  reviewedOf,
  saveStep,
  shopTerms,
  startReception,
} = await import("@/server/modules/receptions/receptions");
const { makeLink, receiptOf } =
  await import("@/server/modules/receptions/links");
const { gateOf, SESSION_COOKIE } =
  await import("@/server/modules/receptions/link-access");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let shop: Awaited<ReturnType<typeof teamShop>>;
const said: string[] = [];
const mailed: { to: string; text: string }[] = [];

const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const run = (action: (f: FormData) => Promise<unknown>, fields: object) =>
  action(form(fields as Record<string, string>)).catch((e: unknown) => e);

// A reception received at the counter, its customer's email the one given, and its link.
async function linked(email: string) {
  const ctx = shop.ctx.reception;
  const customer = (
    await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ana Ñ Código",
      phone: `8${String(randomInt(10_000_000)).padStart(7, "0")}`,
      email,
    })
  ).id;
  const vehicle = (
    await createVehicle(shop.ctx.owner, {
      customerId: customer,
      plate: `CÑ${randomInt(10_000, 99_999)}`,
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
  const rev = async () =>
    String(
      (await owner.query("SELECT revision FROM receptions WHERE id = $1", [id]))
        .rows[0].revision,
    );
  await saveStep(ctx, id, 2, { revision: await rev() });
  await saveStep(ctx, id, 3, { revision: await rev(), reported: "Frenos." });
  await saveStep(ctx, id, 4, {
    revision: await rev(),
    odometer: "1",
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
  const received = await receiveReception(ctx, id, {
    via: "counter",
    agreed: d ? reviewedOf(d, shopTerms(rows[0])) : "",
    acceptedBy: "Ana Ñ Acepta",
  });
  if (!received.ok) throw new Error(received.codes.join());
  const made = await makeLink(ctx, id);
  if (!made.ok) throw new Error(made.code);
  return made.token;
}

beforeAll(async () => {
  shop = await teamShop("Código del enlace");
});
afterAll(async () => {
  await shop.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.ip = `203.0.113.${randomInt(1, 254)}`;
  fake.jar.clear();
  fake.sentry.length = 0;
  fake.tracked.length = 0;
  said.length = 0;
  mailed.length = 0;
  for (const level of ["info", "warn", "error", "log"] as const)
    vi.spyOn(console, level).mockImplementation((...a: unknown[]) => {
      said.push(a.map(String).join(" "));
    });
  process.env.MAILPIT_URL = "http://127.0.0.1:25324";
  vi.stubGlobal("fetch", async (_: URL, init: RequestInit) => {
    const m = JSON.parse(String(init.body));
    mailed.push({ to: m.To[0].Email, text: m.Text });
    return new Response("{}");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the link's code through its actions (F2-J4)", () => {
  it("sends one, says a wrong one at its field, confirms a pasted one into this browser's cookie, and «Salir» ends it; nothing secret in the logs, Sentry or PostHog", async () => {
    const email = `ana.codigo.${randomInt(1e6)}@example.com`;
    const token = await linked(email);
    expect(landing(await run(sendLinkCodeAction, { token }))).toBe(
      `/r/${token}?codigo=enviado`,
    );
    expect(mailed.map((m) => m.to)).toEqual([email]);
    const code = /Su código: (\d{6})/.exec(mailed[0].text)![1];
    const wrong = code === "000000" ? "111111" : "000000";
    expect(
      landing(await run(confirmLinkCodeAction, { token, code: wrong })),
    ).toBe(`/r/${token}?codigo=mal`);
    expect(fake.jar.has(SESSION_COOKIE)).toBe(false);
    expect(
      landing(
        await run(confirmLinkCodeAction, {
          token,
          code: ` ${code.slice(0, 3)} ${code.slice(3)} `,
        }),
      ),
    ).toBe(`/r/${token}`);
    const session = fake.jar.get(SESSION_COOKIE)!;
    expect(session).toMatch(/^[\w-]{43}$/);
    expect(await receiptOf(token, fake.ip, session)).toMatchObject({
      reported: "Frenos.",
    });
    expect(landing(await run(leaveLinkAction, { token }))).toBe(
      `/r/${token}?codigo=salio`,
    );
    expect(fake.jar.has(SESSION_COOKIE)).toBe(false);
    expect(await receiptOf(token, fake.ip, session)).toBeNull();
    // What left the server: steps by name, never the code, a token or the address.
    const out = [...said, JSON.stringify(fake.sentry)].join("\n");
    expect(out).toContain("link.code_sent");
    for (const secret of [code, token, session, email, email.split("@")[0]])
      expect(out, secret).not.toContain(secret);
    expect(fake.tracked).toEqual([]);
  });

  it("a provider that refuses: the page says it was not sent, Sentry hears only the error's kind, and the code does not count as live", async () => {
    const email = `no-llega.${randomInt(1e6)}@example.com`;
    const token = await linked(email);
    expect(landing(await run(sendLinkCodeAction, { token }))).toBe(
      `/r/${token}?codigo=no-salio`,
    );
    expect(mailed).toEqual([]);
    expect(fake.sentry).toEqual([
      [
        "link.code_not_sent",
        expect.objectContaining({ extra: { error: "EmailSendError" } }),
      ],
    ]);
    const gate = await gateOf(token, fake.ip, undefined);
    expect(gate).toMatchObject({ codeUntil: null });
    const out = [...said, JSON.stringify(fake.sentry)].join("\n");
    for (const secret of [token, email, email.split("@")[0]])
      expect(out, secret).not.toContain(secret);
  });
});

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
import {
  codeFor,
  codesAged,
  sessionAged,
  wrongCodes,
} from "./support/link-session";
import { mobile, plateOf, stamp, testIp } from "../support/unique";

// The link's code through its actions (F2-J4): sent, confirmed, left; refused by the provider; never the code, the tokens or the address in the logs, Sentry or PostHog.

const fake = vi.hoisted(() => ({
  ip: "203.0.113.9",
  jar: new Map<string, string>(),
  // The last cookie's life, in seconds.
  maxAge: 0,
  sentry: [] as unknown[],
  tracked: [] as unknown[],
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ "x-forwarded-for": fake.ip, "next-action": "test" }),
  cookies: async () => ({
    get: (name: string) =>
      fake.jar.has(name) ? { name, value: fake.jar.get(name) } : undefined,
    set: (c: { name: string; value: string; maxAge: number }) => {
      fake.jar.set(c.name, c.value);
      fake.maxAge = c.maxAge;
    },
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

const {
  acceptReceiptAction,
  confirmLinkCodeAction,
  leaveLinkAction,
  sendLinkCodeAction,
} = await import("@/app/r/[token]/actions");
const { newFormToken } = await import("@/server/actions/once");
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

// A code mailed for the link, past the minute and the hour of those before.
async function mailedCode(token: string) {
  await codesAged(token);
  await run(sendLinkCodeAction, { token });
  return /Su código: (\d{6})/.exec(mailed.at(-1)!.text)![1];
}
const notThat = (code: string) => (code === "000000" ? "111111" : "000000");

// A reception received at the counter, or by the link when said, its customer's email the one given, and its link.
async function linked(email: string, via: "counter" | "link" = "counter") {
  const ctx = shop.ctx.reception;
  const customer = (
    await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ana Ñ Código",
      phone: mobile(),
      email,
    })
  ).id;
  const vehicle = (
    await createVehicle(shop.ctx.owner, {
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
    ...(via === "link"
      ? { via }
      : {
          via,
          agreed: d ? reviewedOf(d, shopTerms(rows[0])) : "",
          acceptedBy: "Ana Ñ Acepta",
        }),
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
  fake.ip = testIp();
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
    const email = `ana.codigo.${stamp()}@example.com`;
    const token = await linked(email);
    expect(landing(await run(sendLinkCodeAction, { token }))).toBe(
      `/r/${token}?codigo=enviado#top`,
    );
    expect(mailed.map((m) => m.to)).toEqual([email]);
    const code = /Su código: (\d{6})/.exec(mailed[0].text)![1];
    const wrong = code === "000000" ? "111111" : "000000";
    expect(
      landing(await run(confirmLinkCodeAction, { token, code: wrong })),
    ).toBe(`/r/${token}?codigo=mal#codigo`);
    expect(fake.jar.has(SESSION_COOKIE)).toBe(false);
    expect(
      landing(
        await run(confirmLinkCodeAction, {
          token,
          code: ` ${code.slice(0, 3)} ${code.slice(3)} `,
        }),
      ),
    ).toBe(`/r/${token}#top`);
    const session = fake.jar.get(SESSION_COOKIE)!;
    expect(session).toMatch(/^[\w-]{43}$/);
    expect(await receiptOf(token, fake.ip, session)).toMatchObject({
      reported: "Frenos.",
    });
    expect(landing(await run(leaveLinkAction, { token }))).toBe(
      `/r/${token}?codigo=salio#top`,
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

  // F2-J5.
  it("«Recordar este dispositivo por 7 días» gives the cookie 7 days, and 30 minutes without it; a wrong code keeps the box as it was", async () => {
    const token = await linked(`ana.recuerda.${stamp()}@example.com`);
    let code = await mailedCode(token);
    expect(
      landing(
        await run(confirmLinkCodeAction, {
          token,
          code: notThat(code),
          remember: "on",
        }),
      ),
    ).toBe(`/r/${token}?codigo=mal&recordar=1#codigo`);
    expect(
      landing(
        await run(confirmLinkCodeAction, { token, code, remember: "on" }),
      ),
    ).toBe(`/r/${token}#top`);
    expect(fake.maxAge).toBe(7 * 24 * 3600);
    const kept = fake.jar.get(SESSION_COOKIE)!;
    await sessionAged(kept, "6 days");
    expect(await receiptOf(token, fake.ip, kept)).not.toBeNull();
    fake.jar.clear();
    code = await mailedCode(token);
    await run(confirmLinkCodeAction, { token, code });
    expect(fake.maxAge).toBe(30 * 60);
    const short = fake.jar.get(SESSION_COOKIE)!;
    await sessionAged(short, "31 minutes");
    expect(await receiptOf(token, fake.ip, short)).toBeNull();
  });

  it("«Acepto» with a code older than 30 minutes asks for a new one where it is, and the acceptance goes on there, the device still remembered", async () => {
    const token = await linked(`ana.renueva.${stamp()}@example.com`, "link");
    const code = await mailedCode(token);
    await run(confirmLinkCodeAction, { token, code, remember: "on" });
    const old = fake.jar.get(SESSION_COOKIE)!;
    await sessionAged(old, "31 minutes");
    const accept = async () => {
      const r = await receiptOf(token, fake.ip, fake.jar.get(SESSION_COOKIE));
      if (!r || r === "limit") throw new Error("no receipt");
      return landing(
        await run(acceptReceiptAction, {
          token,
          name: "Ana Ñ Código",
          seen: r.seen,
          formToken: newFormToken(),
        }),
      );
    };
    expect(await gateOf(token, fake.ip, old)).toMatchObject({
      session: true,
      fresh: false,
    });
    expect(await accept()).toBe(`/r/${token}?acepto=renovar#renovar`);
    await codesAged(token);
    expect(
      landing(await run(sendLinkCodeAction, { token, from: "acepto" })),
    ).toBe(`/r/${token}?codigo=enviado#renovar`);
    const again = /Su código: (\d{6})/.exec(mailed.at(-1)!.text)![1];
    expect(
      landing(
        await run(confirmLinkCodeAction, {
          token,
          code: notThat(again),
          from: "acepto",
        }),
      ),
    ).toBe(`/r/${token}?codigo=mal#codigo`);
    expect(
      landing(
        await run(confirmLinkCodeAction, {
          token,
          code: again,
          from: "acepto",
        }),
      ),
    ).toBe(`/r/${token}#acepto`);
    expect(fake.maxAge).toBe(7 * 24 * 3600);
    expect(fake.jar.get(SESSION_COOKIE)).not.toBe(old);
    expect(await receiptOf(token, fake.ip, old)).toBeNull();
    expect(await accept()).toBe(`/r/${token}?acepto=aceptada#top`);
  });

  it("ten wrong codes in a row lock the link: the page knows, no code is sent, and the right one starts nothing", async () => {
    const token = await linked(`ana.bloqueo.${stamp()}@example.com`);
    await wrongCodes(token, 9);
    const code = await mailedCode(token);
    mailed.length = 0;
    for (const typed of [notThat(code), code])
      expect(
        landing(await run(confirmLinkCodeAction, { token, code: typed })),
      ).toBe(`/r/${token}?codigo=bloqueado#top`);
    expect(fake.jar.has(SESSION_COOKIE)).toBe(false);
    await codesAged(token);
    expect(landing(await run(sendLinkCodeAction, { token }))).toBe(
      `/r/${token}?codigo=bloqueado#top`,
    );
    expect(mailed).toEqual([]);
    expect(await gateOf(token, fake.ip, undefined)).toMatchObject({
      locked: true,
    });
    expect((await codeFor(token)).answer).toBe("bloqueado");
  });

  it("a provider that refuses: the page says it was not sent, Sentry hears only the error's kind, and the code does not count as live", async () => {
    const email = `no-llega.${stamp()}@example.com`;
    const token = await linked(email);
    expect(landing(await run(sendLinkCodeAction, { token }))).toBe(
      `/r/${token}?codigo=no-salio#top`,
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

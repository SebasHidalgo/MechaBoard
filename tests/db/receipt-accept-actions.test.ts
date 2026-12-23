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
import { sessionOn } from "./support/link-session";
import { teamShop } from "./support/team";
import { mobile, plateOf, testIp } from "../support/unique";

// The customer's «Acepto» through their link (F2-J3): the action, the module and Inicio's list, called directly; each rule the pages show, the server and the database hold.

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  scripts: true,
  ip: "203.0.113.1",
  jar: new Map<string, string>(),
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  requireShopSession: async () => fake.session,
  currentUser: async () => fake.session && { id: fake.session.ctx.profileId },
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      "x-forwarded-for": fake.ip,
      ...(fake.scripts && { "next-action": "test" }),
    }),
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

const { acceptReceiptAction } = await import("@/app/r/[token]/actions");
const { correctReceptionAction, voidReceptionAction } =
  await import("@/app/(app)/app/recepciones/actions");
const { createCustomer } = await import("@/server/modules/customers/customers");
const { createVehicle } = await import("@/server/modules/customers/vehicles");
const {
  awaitingAcceptance,
  draftById,
  receiveReception,
  receptionById,
  reviewedOf,
  saveStep,
  shopTerms,
  startReception,
} = await import("@/server/modules/receptions/receptions");
const { makeLink, receiptOf, revokeLink } =
  await import("@/server/modules/receptions/links");
const { SESSION_COOKIE } =
  await import("@/server/modules/receptions/link-access");
const { newFormToken } = await import("@/server/actions/once");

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
const freshIp = () => {
  fake.ip = testIp();
};

// A reception received today by reception, for the customer to accept through the link unless told; with its link made.
async function received(via: "counter" | "link" = "link", s: Team = shop) {
  const ctx = s.ctx.reception;
  const customer = (
    await createCustomer(s.ctx.owner, {
      kind: "person",
      name: "Ana Ñ Enlace",
      phone: mobile(),
      email: "ana.enlace@example.com",
    })
  ).id;
  const vehicle = (
    await createVehicle(s.ctx.owner, {
      customerId: customer,
      plate: plateOf("GÑ"),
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
  const d = await draftById(ctx, id);
  const answer = await receiveReception(
    ctx,
    id,
    via === "link"
      ? { via }
      : {
          via,
          agreed: d ? reviewedOf(d, shopTerms(rows[0])) : "",
          acceptedBy: "Ana Ñ Acepta",
        },
  );
  if (!answer.ok) throw new Error(answer.codes.join());
  const made = await makeLink(s.ctx.owner, id);
  if (!made.ok) throw new Error(made.code);
  return { id, customer, token: made.token };
}

// The customer's session on the link, in this browser's cookie as «Confirmar» sets it (F2-J4).
const signIn = async (token: string) => {
  const session = await sessionOn(token);
  fake.jar.set(SESSION_COOKIE, session);
  return session;
};
// What the customer's page showed after their code: the `seen` it sends back with «Acepto».
const seenOf = async (token: string) => {
  const r = await receiptOf(token, fake.ip, await signIn(token));
  if (!r || r === "limit") throw new Error("No receipt.");
  return r.seen;
};
const accept = (
  token: string,
  name: string,
  seen: string,
  formToken = newFormToken(),
) => {
  const f = new FormData();
  f.set("formToken", formToken);
  f.set("token", token);
  f.set("name", name);
  f.set("seen", seen);
  return acceptReceiptAction(f).catch((e: unknown) => e);
};

beforeAll(async () => {
  shop = await teamShop("Acepta por enlace");
  other = await teamShop("Acepta por enlace vecino");
});
afterAll(async () => {
  await owner.query("DELETE FROM link_tries");
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.scripts = true;
  freshIp();
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("accepting through the link (F2-J3)", () => {
  it("received «por enlace»: waits on Inicio for the roles that receive; the customer accepts once with their name, and it leaves the list", async () => {
    const r = await received();
    expect(await row(r.id)).toMatchObject({
      status: "received",
      accepted_via: "link",
      accepted_by: null,
      accepted_at: null,
      terms_version: "1.1",
    });
    for (const role of ["owner", "admin", "reception"] as const)
      expect(
        (await awaitingAcceptance(shop.ctx[role])).map((w) => w.id),
      ).toContain(r.id);
    await expect(awaitingAcceptance(shop.ctx.mechanic)).rejects.toThrow();
    expect(
      (await awaitingAcceptance(other.ctx.owner)).map((w) => w.id),
    ).not.toContain(r.id);
    const seen = await seenOf(r.token);
    const sent = newFormToken();
    expect(landing(await accept(r.token, "  Ana Ñ Firma  ", seen, sent))).toBe(
      `/r/${r.token}?acepto=aceptada#top`,
    );
    const done = await row(r.id);
    expect(done).toMatchObject({
      accepted_via: "link",
      accepted_by: "Ana Ñ Firma",
      accepted_staff_id: null,
      terms_version: "1.1",
    });
    expect(done.accepted_at).toBeInstanceOf(Date);
    expect(await receptionById(shop.ctx.mechanic, r.id)).toMatchObject({
      accepted: { via: "link", by: "Ana Ñ Firma", pending: false },
    });
    expect(
      (await awaitingAcceptance(shop.ctx.owner)).map((w) => w.id),
    ).not.toContain(r.id);
    // The same form sent again answers as the first did; another tab, or later, says it is accepted already.
    expect(landing(await accept(r.token, "  Ana Ñ Firma  ", seen, sent))).toBe(
      `/r/${r.token}?acepto=aceptada#top`,
    );
    expect(landing(await accept(r.token, "Otro Nombre", seen))).toBe(
      `/r/${r.token}?acepto=ya#top`,
    );
    expect(await row(r.id)).toMatchObject({
      accepted_by: "Ana Ñ Firma",
      accepted_at: done.accepted_at,
    });
  });

  it("a blank or too long name, and a page left behind by a correction, are refused; nothing is written", async () => {
    const r = await received();
    const seen = await seenOf(r.token);
    expect(landing(await accept(r.token, "   ", seen))).toBe(
      `/r/${r.token}?acepto=nombre#firma`,
    );
    expect(landing(await accept(r.token, "x".repeat(121), seen))).toBe(
      `/r/${r.token}?acepto=nombre#firma`,
    );
    // Corrected while the customer read it: they review it again.
    as("reception");
    const f = new FormData();
    f.set("shopId", shop.shopId);
    f.set("formToken", newFormToken());
    f.set("receptionId", r.id);
    f.set("step", "3");
    f.set("revision", String((await row(r.id)).revision));
    f.set("reported", "Frenos y ruido.");
    await correctReceptionAction(f).catch(() => {});
    expect((await row(r.id)).reported).toBe("Frenos y ruido.");
    expect(landing(await accept(r.token, "Ana Ñ Firma", seen))).toBe(
      `/r/${r.token}?acepto=cambio#top`,
    );
    expect(await row(r.id)).toMatchObject({
      accepted_by: null,
      accepted_at: null,
    });
    expect(
      landing(await accept(r.token, "Ana Ñ Firma", await seenOf(r.token))),
    ).toBe(`/r/${r.token}?acepto=aceptada#top`);
  });

  it("voided: refused, said; an expired or revoked link opens nothing, and «Reenviar enlace» gives one that accepts", async () => {
    const voided = await received();
    as("owner");
    const f = new FormData();
    f.set("shopId", shop.shopId);
    f.set("formToken", newFormToken());
    f.set("receptionId", voided.id);
    f.set("reason", "Se recibió dos veces.");
    await voidReceptionAction(f).catch(() => {});
    expect(
      landing(await accept(voided.token, "Ana", await seenOf(voided.token))),
    ).toBe(`/r/${voided.token}?acepto=anulada#top`);
    expect(await row(voided.id)).toMatchObject({ accepted_at: null });

    const r = await received();
    const seen = await seenOf(r.token);
    await owner.query(
      "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
    );
    try {
      await owner.query(
        "UPDATE reception_links SET expires_at = now() - interval '1 minute' WHERE reception_id = $1",
        [r.id],
      );
    } finally {
      await owner.query(
        "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
      );
    }
    expect(landing(await accept(r.token, "Ana", seen))).toBe(
      `/r/${r.token}#top`,
    );
    const again = await makeLink(shop.ctx.reception, r.id);
    if (!again.ok) throw new Error(again.code);
    const linkId = (
      await owner.query(
        "SELECT id FROM reception_links WHERE reception_id = $1 AND revoked_at IS NULL AND expires_at > now()",
        [r.id],
      )
    ).rows[0].id;
    await signIn(again.token);
    await revokeLink(shop.ctx.owner, r.id, linkId);
    expect(landing(await accept(again.token, "Ana", seen))).toBe(
      `/r/${again.token}#top`,
    );
    expect(await row(r.id)).toMatchObject({ accepted_at: null });
    const third = await makeLink(shop.ctx.owner, r.id);
    if (!third.ok) throw new Error(third.code);
    expect(
      landing(
        await accept(third.token, "Ana Ñ Firma", await seenOf(third.token)),
      ),
    ).toBe(`/r/${third.token}?acepto=aceptada#top`);
  });

  it("an erasure ends the link: nothing is accepted, and Inicio's list leaves it out", async () => {
    const r = await received();
    const seen = await seenOf(r.token);
    await eraseCustomer(shop.ctx.owner, r.customer);
    expect(landing(await accept(r.token, "Ana", seen))).toBe(
      `/r/${r.token}#top`,
    );
    expect(await row(r.id)).toMatchObject({
      accepted_via: "link",
      accepted_at: null,
    });
    expect(
      (await awaitingAcceptance(shop.ctx.owner)).map((w) => w.id),
    ).not.toContain(r.id);
  });

  it("one accepted at the counter is accepted already; its name stays", async () => {
    const r = await received("counter");
    expect(
      landing(await accept(r.token, "Otro Nombre", await seenOf(r.token))),
    ).toBe(`/r/${r.token}?acepto=ya#top`);
    expect(await row(r.id)).toMatchObject({
      accepted_via: "counter",
      accepted_by: "Ana Ñ Acepta",
    });
  });

  it("without scripts, the same answers: a 303 to the page with its code", async () => {
    const r = await received();
    fake.scripts = false;
    const seen = await seenOf(r.token);
    expect(landing(await accept(r.token, " ", seen))).toBe(
      `/r/${r.token}?acepto=nombre#firma`,
    );
    expect(landing(await accept(r.token, "Ana Ñ Firma", seen))).toBe(
      `/r/${r.token}?acepto=aceptada#top`,
    );
  });
});

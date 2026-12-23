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
import { drawnNow } from "./support/open-page";
import { fisica, juridica, landline, mobile, serial } from "../support/unique";

// The customer form's actions (F2-D), called directly: each rule the screen shows, the server holds (docs/tenancy.md).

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
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { createCustomerAction, updateCustomerAction } =
  await import("@/app/(app)/app/clientes/actions");
const { customerById } = await import("@/server/modules/customers/customers");
const { carriedAnswer } = await import("@/server/actions/carry");

let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
const shown = (d: string) => `${d.slice(0, 4)}-${d.slice(4)}`;

const as = (role: Role, s = shop) => {
  fake.session = { ctx: s.ctx[role] };
};
const form = (fields: Record<string, string>, s = shop) => {
  const f = new FormData();
  f.set("shopId", s.shopId);
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
// An edit form opened now, and what it sends.
const opened = async (fields: Record<string, string>, s = shop) =>
  form({ ...(await drawnNow(fields)), ...fields }, s);
// The redirect a success (or a refusal without scripts) ends in.
const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
const created = async (fields: Record<string, string>) => {
  const thrown = await createCustomerAction(form(fields)).catch(
    (e: unknown) => e,
  );
  const to = landing(thrown);
  expect(to).toMatch(
    /^\/app\/clientes\/[0-9a-f-]{36}\?aviso=cliente-agregado$/,
  );
  return to.split("/")[3].split("?")[0];
};

beforeAll(async () => {
  shop = await teamShop("Formulario");
  other = await teamShop("Formulario vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
});
beforeEach(() => {
  fake.scripts = true;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("a new customer", () => {
  it("a person, a mobile's WhatsApp mark dropped, and a cédula as typed", async () => {
    as("reception");
    const phone = mobile();
    const id = await created({
      kind: "person",
      name: "  Begoña Núñez ",
      phone: shown(phone),
      landlineWhatsapp: "on",
      idType: "cedula_fisica",
      idNumber: "1-0234-0567".replace(
        "0234-0567",
        `${serial().slice(-4)}-0567`,
      ),
      email: "Begona@Example.com",
      contactName: "No va",
      companyId: "3101123456",
    });
    as("owner");
    const c = await customerById(shop.ctx.owner, id);
    expect(c).toMatchObject({
      kind: "person",
      name: "Begoña Núñez",
      hasWhatsapp: true,
      landlineWhatsapp: false,
      contacts: {
        phone: `+506${phone}`,
        email: "begona@example.com",
        idType: "cedula_fisica",
        contactName: null,
      },
    });
  });

  it("a company, with its cédula jurídica and its contact", async () => {
    as("admin");
    const number = juridica();
    const contact = mobile();
    const id = await created({
      kind: "company",
      name: "Transportes Ñandú S.A.",
      phone: shown(mobile()),
      companyId: `${number[0]}-${number.slice(1, 4)}-${number.slice(4)}`,
      idType: "dimex",
      idNumber: "no va",
      contactName: "Íñigo Muñoz",
      contactPhone: shown(contact),
    });
    expect((await customerById(shop.ctx.owner, id))?.contacts).toMatchObject({
      idType: "cedula_juridica",
      idNumber: number,
      contactName: "Íñigo Muñoz",
      contactPhone: `+506${contact}`,
    });
  });

  it("refuses a repeated phone at its field, naming who has it", async () => {
    as("reception");
    const phone = mobile();
    const first = await created({
      kind: "person",
      name: "Begoña Repetida",
      phone,
    });
    const answer = await createCustomerAction(
      form({ kind: "person", name: "Otra persona", phone: shown(phone) }),
    );
    expect(answer).toMatchObject({
      ok: false,
      fieldErrors: {
        phone: "Ya existe un cliente con este teléfono: Begoña Repetida.",
      },
      existing: { field: "phone", id: first, name: "Begoña Repetida" },
      values: { name: "Otra persona" },
    });
  });

  it("refuses a repeated cédula jurídica at the company's field", async () => {
    as("owner");
    const number = juridica();
    const first = await created({
      kind: "company",
      name: "Acarreos Ñ",
      phone: mobile(),
      companyId: number,
    });
    expect(
      await createCustomerAction(
        form({
          kind: "company",
          name: "Acarreos Ñ Dos",
          phone: mobile(),
          companyId: number,
        }),
      ),
    ).toMatchObject({
      fieldErrors: {
        companyId: "Ya existe un cliente con esta identificación: Acarreos Ñ.",
      },
      existing: { field: "companyId", id: first },
    });
  });

  it("says each field's problem, the identification's by its type", async () => {
    as("reception");
    expect(
      await createCustomerAction(
        form({
          kind: "person",
          name: "",
          phone: "1234",
          idType: "dimex",
          idNumber: "123",
          email: "sin-arroba",
          notes: "x".repeat(501),
        }),
      ),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        name: "Escriba el nombre, hasta 120 letras.",
        phone: expect.stringMatching(/^Escriba los 8 dígitos/),
        idNumber: "El DIMEX tiene 11 o 12 dígitos.",
        email: expect.stringMatching(/^Revise el correo/),
        notes: "Las notas llevan hasta 500 letras.",
      },
    });
    expect(
      await createCustomerAction(
        form({ kind: "company", name: "Sin cédula S.A.", phone: mobile() }),
      ),
    ).toMatchObject({ fieldErrors: { companyId: expect.any(String) } });
    expect(
      await createCustomerAction(
        form({
          kind: "person",
          name: "Sin tipo",
          phone: mobile(),
          idNumber: fisica(),
        }),
      ),
    ).toMatchObject({ fieldErrors: { idType: expect.any(String) } });
  });

  it("a mechanic is refused", async () => {
    as("mechanic");
    expect(
      await createCustomerAction(
        form({ kind: "person", name: "Ñ Mecánico", phone: mobile() }),
      ),
    ).toMatchObject({ ok: false, error: "Su rol no permite esta acción." });
  });

  it("before the scripts, a refusal lands on the form with its codes, never a value", async () => {
    as("reception");
    const phone = mobile();
    const first = await created({ kind: "person", name: "Ña Uno", phone });
    fake.scripts = false;
    // The page's answer, as the page reads it from the address and its cookie.
    const answerAt = async (to: string) => {
      expect(to).toMatch(/^\/app\/clientes\/nuevo\?respuesta=[\w-]+$/);
      const sealed = [...fake.jar.values()].join();
      // Needles long enough that the random nonce and the sealed cookie never hold one by chance.
      for (const typed of [phone, "Ña Dos", "Ña Tres", "8123456"])
        expect(`${to}${sealed}`).not.toContain(typed);
      return carriedAnswer(
        Object.fromEntries(new URL(to, "http://x").searchParams),
      );
    };
    const repeated = await createCustomerAction(
      form({ kind: "person", name: "Ña Dos", phone }),
    ).catch((e: unknown) => e);
    expect(await answerAt(landing(repeated))).toMatchObject({
      carried: true,
      fieldErrors: { phone: expect.stringContaining("Ya existe") },
      existing: { field: "phone", id: first },
    });
    const invalid = await createCustomerAction(
      form({
        kind: "person",
        name: "Ña Tres",
        phone: "8123456",
        idType: "nite",
        idNumber: "9",
      }),
    ).catch((e: unknown) => e);
    const answer = await answerAt(landing(invalid));
    expect(
      Object.keys(
        answer?.ok === false ? (answer.fieldErrors ?? {}) : {},
      ).sort(),
    ).toEqual(["idNumber", "phone"]);
  });
});

describe("editing a customer", () => {
  it("saves the whole form and lands on the customer's page", async () => {
    as("owner");
    const id = await created({
      kind: "person",
      name: "Ñora Vieja",
      phone: mobile(),
    });
    const phone = mobile();
    const thrown = await updateCustomerAction(
      await opened({
        customerId: id,
        kind: "person",
        name: "Ñora Nueva",
        phone,
        notes: "Llamar en la tarde",
      }),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toBe(`/app/clientes/${id}?aviso=cliente-guardado`);
    expect(await customerById(shop.ctx.owner, id)).toMatchObject({
      name: "Ñora Nueva",
      contacts: { phone: `+506${phone}`, notes: "Llamar en la tarde" },
    });
  });

  it("a mobile changed to a landline offers WhatsApp only when «Este fijo tiene WhatsApp» is marked; a mobile never keeps the mark (F2-J2)", async () => {
    as("reception");
    const id = await created({
      kind: "person",
      name: "Ñico Fijo",
      phone: mobile(),
    });
    const save = async (fields: Record<string, string>) =>
      updateCustomerAction(
        await opened({
          customerId: id,
          kind: "person",
          name: "Ñico Fijo",
          ...fields,
        }),
      ).catch((e: unknown) => e);
    const line = () => customerById(shop.ctx.owner, id);
    const fixed = () => landline();
    await save({ phone: fixed() });
    expect(await line()).toMatchObject({
      phoneLine: "landline",
      hasWhatsapp: false,
      landlineWhatsapp: false,
    });
    await save({ phone: mobile(), landlineWhatsapp: "on" });
    expect(await line()).toMatchObject({
      hasWhatsapp: true,
      landlineWhatsapp: false,
    });
    await save({ phone: fixed(), landlineWhatsapp: "on" });
    expect(await line()).toMatchObject({
      hasWhatsapp: true,
      landlineWhatsapp: true,
    });
  });

  it("reception keeps the identification it never saw, unless it changes it", async () => {
    as("owner");
    const number = fisica();
    const id = await created({
      kind: "person",
      name: "Ñeco Cédula",
      phone: mobile(),
      idType: "cedula_fisica",
      idNumber: number,
    });
    as("reception");
    const phone = mobile();
    const kept = await updateCustomerAction(
      await opened({
        customerId: id,
        kind: "person",
        name: "Ñeco",
        phone,
        idKept: "1",
      }),
    ).catch((e: unknown) => e);
    expect(landing(kept)).toBe(`/app/clientes/${id}?aviso=cliente-guardado`);
    const saved = await customerById(shop.ctx.owner, id);
    expect(saved?.name).toBe("Ñeco");
    expect(saved?.contacts).toMatchObject({
      idType: "cedula_fisica",
      idNumber: number,
    });
    expect(
      await updateCustomerAction(
        await opened({
          customerId: id,
          kind: "company",
          name: "Ñeco S.A.",
          phone,
          idKept: "1",
        }),
      ),
    ).toMatchObject({ fieldErrors: { idChange: expect.any(String) } });
    await updateCustomerAction(
      await opened({
        customerId: id,
        kind: "person",
        name: "Ñeco",
        phone,
        idKept: "1",
        idChange: "on",
        idType: "",
        idNumber: "",
      }),
    ).catch(() => {});
    expect((await customerById(shop.ctx.owner, id))?.contacts).toMatchObject({
      idType: null,
      idNumber: null,
    });
  });

  it("refuses another shop's customer as gone, and a repeated phone at its field", async () => {
    as("owner");
    const phone = mobile();
    const taken = await created({ kind: "person", name: "Ñ Ocupado", phone });
    const id = await created({
      kind: "person",
      name: "Ñ Libre",
      phone: mobile(),
    });
    expect(
      await updateCustomerAction(
        await opened({
          customerId: id,
          kind: "person",
          name: "Ñ Libre",
          phone,
        }),
      ),
    ).toMatchObject({
      fieldErrors: {
        phone: "Ya existe un cliente con este teléfono: Ñ Ocupado.",
      },
      existing: { id: taken },
    });
    as("owner", other);
    expect(
      await updateCustomerAction(
        await opened(
          { customerId: id, kind: "person", name: "Ñ Ajeno", phone: mobile() },
          other,
        ),
      ),
    ).toMatchObject({
      ok: false,
      error: "Ese cliente ya no está en el taller.",
    });
    fake.scripts = false;
    const thrown = await updateCustomerAction(
      await opened(
        { customerId: "../../admin", kind: "person", name: "", phone: "" },
        other,
      ),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toBe("/app/clientes?aviso=cliente-no-esta");
    const gone = await updateCustomerAction(
      await opened(
        { customerId: id, kind: "person", name: "Ñ Ajeno", phone: mobile() },
        other,
      ),
    ).catch((e: unknown) => e);
    expect(landing(gone)).toBe("/app/clientes?aviso=cliente-no-esta");
  });

  it("never creates: without a customer it is refused as gone", async () => {
    as("owner");
    const phone = mobile();
    for (const customerId of [undefined, ""]) {
      const fields = { kind: "person", name: "Ñ Colado", phone };
      expect(
        await updateCustomerAction(
          await opened(
            customerId === undefined ? fields : { ...fields, customerId },
          ),
        ),
      ).toMatchObject({
        ok: false,
        error: "Ese cliente ya no está en el taller.",
      });
    }
    expect(await created({ kind: "person", name: "Ñ Colado", phone })).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });
});

const { ownerAction, searchOwnersAction } =
  await import("@/app/(app)/app/clientes/actions");

describe("a vehicle's owner, chosen in its form (F2-F2)", () => {
  it("is searched in R11's order as the role sees them; a mechanic is refused", async () => {
    as("reception");
    const phone = mobile();
    const id = await created({
      kind: "person",
      name: "Olga Ñ Dueña",
      phone: shown(phone),
    });
    const answer = await searchOwnersAction(form({ q: "olga ñ dueña" }));
    expect(answer.ok && answer.data.idLimited).toBe(false);
    expect(answer.ok && answer.data.owners[0]).toEqual({
      id,
      kind: "person",
      name: "Olga Ñ Dueña",
      phone: `+506${phone}`,
      vehicles: [],
      vehicleCount: 0,
    });
    expect(await searchOwnersAction(form({ q: "  " }))).toEqual({
      ok: true,
      data: { owners: [], idLimited: false },
    });
    as("mechanic");
    expect(await searchOwnersAction(form({ q: "olga" }))).toMatchObject({
      ok: false,
      error: "Su rol no permite esta acción.",
    });
    expect(await ownerAction(form({ id }))).toMatchObject({ ok: false });
  });

  it("an identification is matched only when «Buscar» sent it, never while typing (F2-F3)", async () => {
    as("owner");
    const company = juridica();
    const id = await created({
      kind: "company",
      name: "Ñ Cédula Buscada",
      phone: shown(mobile()),
      companyId: company,
    });
    const typed = await searchOwnersAction(form({ q: company }));
    expect(typed.ok && typed.data.owners.map((o) => o.id)).not.toContain(id);
    const sent = await searchOwnersAction(form({ q: company, buscar: "1" }));
    expect(sent.ok && sent.data.owners.map((o) => o.id)).toEqual([id]);
  });

  it("«Usar ese cliente» gets the one found, never an erased one or another shop's", async () => {
    as("owner");
    const id = await created({
      kind: "company",
      name: "Ñ Flotas",
      phone: shown(mobile()),
      companyId: juridica(),
    });
    expect(await ownerAction(form({ id }))).toMatchObject({
      ok: true,
      data: { id, kind: "company", name: "Ñ Flotas" },
    });
    as("owner", other);
    expect(await ownerAction(form({ id }, other))).toEqual({
      ok: true,
      data: null,
    });
    as("owner");
    await eraseCustomer(shop.ctx.owner, id);
    expect(await ownerAction(form({ id }))).toEqual({ ok: true, data: null });
  });

  it("a new customer saved in place answers with the owner; without it, lands chosen in the vehicle's page", async () => {
    as("reception");
    const phone = mobile();
    const inPlace = await createCustomerAction(
      form({
        kind: "person",
        name: "Ñ En Sitio",
        phone: shown(phone),
        recibir: "BTR482",
        enSitio: "1",
      }),
    );
    expect(inPlace).toMatchObject({
      ok: true,
      data: { kind: "person", name: "Ñ En Sitio", phone: `+506${phone}` },
    });
    const vehicle = "0b9c6a3e-5f1d-4c2b-8a7e-2d4f6b8c0e1a";
    const before = "1b9c6a3e-5f1d-4c2b-8a7e-2d4f6b8c0e1a";
    const thrown = await createCustomerAction(
      form({
        kind: "person",
        name: "Ñ Por Dirección",
        phone: shown(mobile()),
        paraVehiculo: vehicle,
        // Whose it was when the form was drawn: the choice is made over that owner (F2-K2).
        de: before,
        volver: "https://example.com/x",
      }),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toMatch(
      new RegExp(
        `^/app/vehiculos/${vehicle}/dueno\\?dueno=[0-9a-f-]{36}&de=${before}&aviso=cliente-agregado$`,
      ),
    );
  });
});

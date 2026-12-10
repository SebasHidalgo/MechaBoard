import { afterEach, describe, expect, it, vi } from "vitest";

// Invitar's review step (docs/tenancy.md, "Shop invitations"): what the database says the address is decides the draft.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  // Posted by the page's scripts: answers come back in place.
  headers: async () =>
    new Headers({ host: "127.0.0.1:3000", "next-action": "review" }),
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  }),
}));
const kinds = vi.hoisted(() => ({
  answer: "new_person",
  asked: [] as string[],
}));
vi.mock("@/server/modules/admin/access", () => ({
  adminGate: async () => ({
    ok: true,
    user: { id: "admin-1", email: "admin@prueba.cr", aal: "aal2" },
    ctx: { profileId: "admin-1", aal: "aal2" },
  }),
}));
vi.mock("@/server/modules/admin/invitations", async (original) => ({
  ...(await original<typeof import("@/server/modules/admin/invitations")>()),
  addressKind: async (_ctx: unknown, address: string) => {
    kinds.asked.push(address);
    return kinds.answer;
  },
}));

const { reviewInvitation } = await import("@/app/(app)/admin/actions");
const { readDraft } = await import("@/app/(app)/admin/draft");

afterEach(() => {
  jar.clear();
  kinds.asked.length = 0;
  kinds.answer = "new_person";
});

async function review(fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  const answer = await reviewInvitation(form).catch((e: unknown) => e);
  const digest = String((answer as { digest?: string })?.digest ?? "");
  return {
    to: digest.split(";")[2] ?? null,
    answer: answer as { ok?: boolean; fieldErrors?: Record<string, string> },
    draft: readDraft(jar.get("mechaboard_borrador")),
  };
}

const typed = {
  personName: "Marta Ñúñez",
  shopName: "Taller Ñandú",
  email: " Marta@Prueba.cr ",
};

describe("reviewing an invitation", () => {
  it("a new person's address: the draft keeps their name", async () => {
    const r = await review(typed);
    expect(kinds.asked).toEqual(["marta@prueba.cr"]);
    expect(r.to).toBe("/admin/invitar?revisar=1");
    expect(r.draft).toEqual({
      kind: "new_person",
      email: "marta@prueba.cr",
      personName: "Marta Ñúñez",
      shopName: "Taller Ñandú",
    });
  });

  it.each(["Marta Ñúñez", ""])(
    "an existing account's address switches the draft to that kind, with no name (typed: «%s»)",
    async (personName) => {
      kinds.answer = "existing_account";
      const r = await review({ ...typed, personName });
      expect(r.to).toBe("/admin/invitar?revisar=1");
      expect(r.draft).toEqual({
        kind: "existing_account",
        email: "marta@prueba.cr",
        shopName: "Taller Ñandú",
      });
    },
  );

  it("a new person's address with no name: the name is asked for, at its field", async () => {
    const r = await review({ ...typed, personName: "" });
    expect(r.to).toBeNull();
    expect(r.answer).toMatchObject({
      ok: false,
      fieldErrors: {
        personName:
          "Ese correo no tiene cuenta todavía: escriba el nombre de la persona, por lo menos 2 letras.",
      },
    });
    expect(r.draft).toBeNull();
  });

  it("an admin's address: refused at the email field", async () => {
    kinds.answer = "admin";
    const r = await review(typed);
    expect(r.answer).toMatchObject({
      ok: false,
      fieldErrors: {
        email:
          "Ese correo es de una cuenta de Administración: no puede abrir un taller.",
      },
    });
    expect(r.draft).toBeNull();
  });

  it("an address that is not one: refused at its field, before asking the database", async () => {
    const r = await review({ ...typed, email: "no es un correo" });
    expect(r.answer.fieldErrors?.email).toBeDefined();
    expect(kinds.asked).toEqual([]);
  });
});

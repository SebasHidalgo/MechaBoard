import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ANSWER_PARAM, RELOAD, refusalToast } from "@/lib/answer";

// Every form's refusal posted before the page's scripts reaches its page (docs/forms.md, "Before the scripts").
const req = vi.hoisted(() => ({
  scripts: false,
  user: null as null | { id: string },
  jar: new Map<string, { value: string; options?: { path?: string } }>(),
  // The reload store (form_reloads), in memory: a reload's values wait there, by key and person.
  store: new Map<string, { person: string; sealed: Buffer }>(),
  full: false,
  calls: [] as string[],
}));
vi.mock("@/server/db", async (original) => {
  const db = await original<typeof import("@/server/db")>();
  return {
    ...db,
    reloadStore: {
      keep: async (key: string, person: string, sealed: Buffer) => {
        req.calls.push("keep");
        if (req.full) throw new db.ReloadLimitError("form_reload_limit");
        req.store.set(key, { person, sealed });
      },
      read: async (key: string, person: string) => {
        req.calls.push("read");
        const row = req.store.get(key);
        return row?.person === person ? row.sealed : null;
      },
    },
  };
});
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(req.scripts ? { "next-action": "abc123" } : {}),
  cookies: async () => ({
    set: (name: string, value: string, options?: { path?: string }) =>
      req.jar.set(name, { value, options }),
    get: (name: string) => req.jar.get(name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => req.user,
  requireShopSession: async () => null,
}));

const { publicAction, Refusal } = await import("@/server/actions/build");
const { ANSWER_COOKIE, carriedAnswer, RELOADS_FULL } =
  await import("@/server/actions/carry");
// The address's marker of a reload's values (carry.ts).
const RELOAD_PARAM = "recarga";

beforeEach(() => {
  req.scripts = false;
  req.user = null;
  req.jar.clear();
  req.store.clear();
  req.full = false;
  req.calls.length = 0;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const landing = async (p: Promise<unknown>) => {
  const thrown = await p.catch((e: unknown) => e);
  return String((thrown as { digest?: string }).digest ?? "").split(";")[2];
};
const nonceOf = (url: string) =>
  new URL(url, "http://x").searchParams.get(ANSWER_PARAM) ?? "";

describe("a refusal posted before the scripts", () => {
  const save = publicAction(
    {
      schema: z.object({ name: z.string().min(2), why: z.string() }),
      fields: { name: "Escriba su nombre." },
      page: (sent) => `/registro?paso=${sent.get("why") === "x" ? 2 : 1}`,
    },
    async ({ why }) => {
      if (why === "busy") throw new Refusal("Intente de nuevo en un momento.");
      if (why === "boom") throw new Error("database down");
      return null;
    },
  );

  it("a field's problem lands on the form's page with its answer, never what was typed", async () => {
    const to = await landing(save(form({ name: "Ñ", why: "x" })));
    expect(to).toMatch(/^\/registro\?paso=2&respuesta=[\w-]+$/);
    const cookie = req.jar.get(ANSWER_COOKIE);
    expect(cookie?.options?.path).toBe("/");
    expect(cookie?.value).not.toContain("Escriba");
    expect(await carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) })).toEqual({
      ok: false,
      error: "Escriba su nombre.",
      fieldErrors: { name: "Escriba su nombre." },
      carried: true,
    });
  });

  it("a refusal that is no field's, and a failure, land the same way", async () => {
    const busy = await landing(save(form({ name: "Ñandú", why: "busy" })));
    expect(await carriedAnswer({ [ANSWER_PARAM]: nonceOf(busy) })).toEqual({
      ok: false,
      error: "Intente de nuevo en un momento.",
      carried: true,
    });
    const boom = await landing(save(form({ name: "Ñandú", why: "boom" })));
    expect(
      await carriedAnswer({ [ANSWER_PARAM]: nonceOf(boom) }),
    ).toMatchObject({ error: expect.stringMatching(/código/i) });
  });

  it("only the address that names it shows it, and only intact", async () => {
    const to = await landing(save(form({ name: "Ñ", why: "x" })));
    expect(await carriedAnswer({})).toBeNull();
    expect(await carriedAnswer({ [ANSWER_PARAM]: "otro" })).toBeNull();
    const { value } = req.jar.get(ANSWER_COOKIE)!;
    // A character in the middle: the last ones may decode to the same bytes.
    req.jar.set(ANSWER_COOKIE, {
      value: `${value.slice(0, 20)}${value[20] === "A" ? "B" : "A"}${value.slice(21)}`,
    });
    expect(await carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) })).toBeNull();
  });

  it("after «Ver cantones», a refusal lands without the reload's values, which would hide it", async () => {
    const after = publicAction(
      {
        schema: z.object({ name: z.string().min(2) }),
        fields: { name: "Escriba su nombre." },
        page: `/app/ajustes?${RELOAD_PARAM}=${"a".repeat(22)}`,
      },
      async () => null,
    );
    const to = await landing(after(form({ name: "Ñ" })));
    expect(to).toMatch(/^\/app\/ajustes\?respuesta=[\w-]+$/);
  });

  it("is read only by whom it was carried for, in the shop they were in", async () => {
    req.user = { id: "persona-a" };
    req.jar.set("mechaboard_shop", { value: "taller-1" });
    const to = await landing(save(form({ name: "Ñ", why: "x" })));
    const read = () => carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) });
    expect(await read()).toMatchObject({ carried: true });
    req.jar.set("mechaboard_shop", { value: "taller-2" });
    expect(await read()).toBeNull();
    req.jar.set("mechaboard_shop", { value: "taller-1" });
    req.user = { id: "persona-b" };
    expect(await read()).toBeNull();
    req.user = null;
    expect(await read()).toBeNull();
  });

  it("one cookie for every page: a page's answer, then its child page's, both read where they land", async () => {
    const parent = await landing(save(form({ name: "Ñ", why: "y" })));
    expect(
      await carriedAnswer({ [ANSWER_PARAM]: nonceOf(parent) }),
    ).toMatchObject({ carried: true });
    const child = await landing(save(form({ name: "Ñ", why: "x" })));
    expect(req.jar.get(ANSWER_COOKIE)?.options?.path).toBe("/");
    expect(
      await carriedAnswer({ [ANSWER_PARAM]: nonceOf(child) }),
    ).toMatchObject({ carried: true });
    // The earlier one was answered already: its marker reads nothing now.
    expect(await carriedAnswer({ [ANSWER_PARAM]: nonceOf(parent) })).toBeNull();
  });

  it("for someone signed in, what was sent comes back with it, a cleared field empty, never in the cookie", async () => {
    req.user = { id: "persona-a" };
    const to = await landing(save(form({ name: "Ñ", why: "x", fuel: "" })));
    expect(req.jar.get(ANSWER_COOKIE)?.value).not.toContain("Ñ");
    const kept = [...req.store.values()].map((r) => r.sealed.toString());
    expect(kept).toHaveLength(1);
    expect(kept[0]).not.toContain("Ñ");
    const back = await carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) });
    expect(back).toMatchObject({
      carried: true,
      fieldErrors: { name: "Escriba su nombre." },
      values: { name: "Ñ", why: "x", fuel: "" },
    });
    // Every problem at its field and nothing to type again: no toast.
    expect(refusalToast(back, ["name"])).toBeNull();
  });

  it("a one-time code never comes back, and the page asks for everything again", async () => {
    req.user = { id: "persona-a" };
    const code = publicAction(
      {
        schema: z.object({ code: z.string().length(6) }),
        fields: { code: "Escriba los 6 dígitos." },
        page: "/admin/seguridad",
        keep: false,
      },
      async () => null,
    );
    const to = await landing(code(form({ code: "12" })));
    expect(req.store.size).toBe(0);
    const back = await carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) });
    expect(back).not.toHaveProperty("values");
    expect(refusalToast(back, ["code"])).toMatchObject({ variant: "warning" });
  });

  it("past the person's live reloads, the answer still lands, without what was sent", async () => {
    req.user = { id: "persona-a" };
    req.full = true;
    const to = await landing(save(form({ name: "Ñ", why: "x" })));
    expect(to).toMatch(/^\/registro\?paso=2&respuesta=[\w-]+$/);
    expect(await carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) })).toEqual({
      ok: false,
      error: "Escriba su nombre.",
      fieldErrors: { name: "Escriba su nombre." },
      carried: true,
    });
  });

  it("with the scripts, it answers in place with what was sent", async () => {
    req.scripts = true;
    expect(await save(form({ name: "Ñ", why: "x" }))).toMatchObject({
      ok: false,
      fieldErrors: { name: "Escriba su nombre." },
      values: { name: "Ñ", why: "x" },
    });
    expect(req.jar.size).toBe(0);
  });
});

describe("«Ver marcas» and the like, before the scripts (F2-H)", () => {
  const ran: string[] = [];
  const spec = {
    schema: z.object({ plate: z.string().min(2), type: z.string() }),
    page: "/app/clientes/c1/vehiculos/nuevo?respuesta=viejo",
  };
  const save = publicAction({ ...spec, reload: true }, async ({ plate }) => {
    ran.push(plate);
    return null;
  });
  const reload = (fields: Record<string, string>) =>
    landing(save(form({ ...fields, [RELOAD]: "marcas" })));
  const nonce = (url: string) =>
    new URL(url, "http://x").searchParams.get(RELOAD_PARAM) ?? "";

  it("sends the form back to its page with everything typed, never in the address or a cookie", async () => {
    req.user = { id: "persona-a" };
    const to = await reload({ plate: "b", type: "pickup", formToken: "t" });
    expect(to).toMatch(
      /^\/app\/clientes\/c1\/vehiculos\/nuevo\?recarga=[\w-]{22}$/,
    );
    expect(ran).toEqual([]);
    expect(req.jar.size).toBe(0);
    const kept = [...req.store.values()].map((r) => r.sealed.toString());
    expect(kept).toHaveLength(1);
    expect(kept[0]).not.toContain("pickup");
    expect(await carriedAnswer({ [RELOAD_PARAM]: nonce(to) })).toEqual({
      ok: false,
      error: "",
      values: { plate: "b", type: "pickup" },
      reloaded: true,
    });
  });

  it("is read only by whom it was sent by, in the shop they were in, and only with its address", async () => {
    req.user = { id: "persona-a" };
    req.jar.set("mechaboard_shop", { value: "taller-1" });
    const to = await reload({ plate: "b", type: "pickup" });
    const read = (n = nonce(to)) => carriedAnswer({ [RELOAD_PARAM]: n });
    expect(await read()).toMatchObject({ reloaded: true });
    expect(await read("x".repeat(22))).toBeNull();
    expect(req.store.size).toBe(1);
    req.jar.set("mechaboard_shop", { value: "taller-2" });
    expect(await read()).toBeNull();
    req.jar.set("mechaboard_shop", { value: "taller-1" });
    req.user = { id: "persona-b" };
    expect(await read()).toBeNull();
  });

  it("opening the page with its address only reads the store: a GET never writes", async () => {
    req.user = { id: "persona-a" };
    const to = await reload({ plate: "b", type: "pickup" });
    req.calls.length = 0;
    await carriedAnswer({ [RELOAD_PARAM]: nonce(to) });
    await carriedAnswer({ [RELOAD_PARAM]: "x".repeat(22) });
    expect(req.calls).toEqual(["read", "read"]);
    req.user = null;
    req.calls.length = 0;
    expect(await carriedAnswer({ [RELOAD_PARAM]: nonce(to) })).toBeNull();
    expect(req.calls).toEqual([]);
  });

  it("past the person's live reloads, the page comes back without the values and says so", async () => {
    req.user = { id: "persona-a" };
    req.full = true;
    const to = await reload({ plate: "b", type: "pickup" });
    expect(to).toMatch(
      /^\/app\/clientes\/c1\/vehiculos\/nuevo\?respuesta=[\w-]+$/,
    );
    expect(req.store.size).toBe(0);
    expect(await carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) })).toEqual({
      ok: false,
      error: RELOADS_FULL,
      tone: "warning",
      carried: true,
    });
  });

  it("leaves out a value longer than any field takes", async () => {
    req.user = { id: "persona-a" };
    const to = await reload({ plate: "ñ".repeat(2001), type: "pickup" });
    expect(await carriedAnswer({ [RELOAD_PARAM]: nonce(to) })).toMatchObject({
      values: { type: "pickup" },
    });
  });

  it("keeps a long text of many lines, which a browser sends with two characters each, and every field as the form was drawn", async () => {
    req.user = { id: "persona-a" };
    const typed = `${"ñ".repeat(1900)}${"\r\n".repeat(100)}`;
    const drawn = "x".repeat(2001);
    const to = await reload({ plate: typed, base_damages: drawn });
    expect(await carriedAnswer({ [RELOAD_PARAM]: nonce(to) })).toMatchObject({
      values: {
        plate: typed.replaceAll("\r\n", "\n"),
        base_damages: drawn,
      },
    });
  });

  it("keeps nothing for someone not signed in: the page comes back empty", async () => {
    const to = await reload({ plate: "b", type: "pickup" });
    expect(to).toMatch(/\?recarga=[\w-]{22}$/);
    expect(req.store.size).toBe(0);
    expect(await carriedAnswer({ [RELOAD_PARAM]: nonce(to) })).toBeNull();
  });

  it("only a form whose action takes it: any other is checked as sent and refused with it", async () => {
    req.user = { id: "persona-a" };
    const other = publicAction(spec, async () => null);
    const to = await landing(
      other(form({ plate: "b", type: "pickup", [RELOAD]: "marcas" })),
    );
    expect(to).toMatch(/\?respuesta=[\w-]+$/);
    expect(await carriedAnswer({ [ANSWER_PARAM]: nonceOf(to) })).toMatchObject({
      carried: true,
      values: { plate: "b", type: "pickup" },
    });
  });

  it("with the scripts there is no such button: the form is checked as sent", async () => {
    req.scripts = true;
    expect(
      await save(form({ plate: "b", type: "pickup", [RELOAD]: "marcas" })),
    ).toMatchObject({ ok: false });
    expect(req.store.size).toBe(0);
  });

  it("says nothing, unless the page cleared something", () => {
    const back = { ok: false, error: "", values: {}, reloaded: true } as const;
    expect(refusalToast(back)).toBeNull();
    expect(
      refusalToast({
        ...back,
        error: "Se quitó la marca: «BMW» no tiene modelos de tipo «Pickup».",
      }),
    ).toEqual({
      variant: "info",
      text: "Se quitó la marca: «BMW» no tiene modelos de tipo «Pickup».",
    });
  });
});

describe("the form's toast for a carried answer", () => {
  it("says the fields came back as saved, when only fields were refused", () => {
    expect(
      refusalToast(
        {
          ok: false,
          error: "x",
          fieldErrors: { name: "Escriba su nombre." },
          carried: true,
        },
        ["name"],
      ),
    ).toEqual({
      variant: "warning",
      text: "No se guardó: corrija lo marcado y revise los demás datos antes de guardar.",
      from: [ANSWER_PARAM],
    });
  });

  it("says the refusal itself otherwise, and forgets the address's marker", () => {
    expect(
      refusalToast({ ok: false, error: "Intente luego.", carried: true }, []),
    ).toEqual({
      variant: "error",
      text: "Intente luego.",
      from: [ANSWER_PARAM],
    });
  });
});

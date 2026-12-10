import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The landing's answers to a send made before its scripts: a 303 to a code, never what was typed.
const request = vi.hoisted(() => ({
  scripts: false,
  jar: new Map<string, { value: string; options?: unknown }>(),
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      "x-forwarded-for": "10.9.8.7",
      host: "mechaboard.lan",
      ...(request.scripts && { "next-action": "abc" }),
    }),
  cookies: async () => ({
    set: (name: string, value: string, options?: unknown) =>
      request.jar.set(name, { value, options }),
    get: (name: string) => request.jar.get(name),
    has: (name: string) => request.jar.has(name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));
process.env.PILOT_FAKE = "1";
process.env.PILOT_FAKE_LOG = join(
  mkdtempSync(join(tmpdir(), "pilot-no-scripts-")),
  "log.jsonl",
);

const { requestPilot } = await import("@/app/(marketing)/actions");
const { PilotFieldError, PilotSent } =
  await import("@/app/(marketing)/PilotForm");
const { newFormToken } = await import("@/server/actions/once");
const { PILOT_REFUSED, PILOT_SENT_COOKIE, pilotRefusedAt } =
  await import("@/lib/pilot");

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    nombre: "Ñandú Muñoz",
    taller: "Taller Ñ",
    whatsapp: "8123-4567",
    mecanicos: "1-2",
    consentimiento: "si",
    formToken: newFormToken(),
    ...fields,
  }))
    f.set(k, v);
  return f;
};
// Where a redirect thrown by the action points (Next's digest: NEXT_REDIRECT;type;url;status;).
const redirectOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { digest?: string }) => e.digest?.split(";")[2] ?? String(e),
  );

beforeEach(() => {
  request.scripts = false;
  request.jar.clear();
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("a send before the scripts", () => {
  it("that goes through: the sender's browser keeps a cookie with no data in it", async () => {
    expect(await redirectOf(requestPilot(form({})))).toBe("/?enviado=1#demo");
    expect(request.jar.get(PILOT_SENT_COOKIE)).toEqual({
      value: "1",
      options: expect.objectContaining({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 3600,
      }),
    });
  });

  it("with the scripts: no cookie, the page answers itself", async () => {
    request.scripts = true;
    expect(await requestPilot(form({}))).toEqual({ ok: true, data: null });
    expect(request.jar.has(PILOT_SENT_COOKIE)).toBe(false);
  });

  it("with fields that do not pass: a code per field, never a value", async () => {
    const to = await redirectOf(
      requestPilot(
        form({
          nombre: "   ",
          whatsapp: "2222-3333",
          mecanicos: "",
          consentimiento: "",
        }),
      ),
    );
    expect(to).toBe(
      "/?campos=nombre.vacio,whatsapp.fijo,mecanicos.vacio,consentimiento.vacio#demo",
    );
    expect(to).not.toMatch(/2222|3333/);
  });

  it.each([
    [{ taller: "x".repeat(121) }, "taller.largo"],
    [{ whatsapp: "123" }, "whatsapp.numero"],
    [{ nombre: "x".repeat(81) }, "nombre.largo"],
  ])("%j travels as %s", async (fields, code) => {
    expect(await redirectOf(requestPilot(form(fields)))).toBe(
      `/?campos=${code}#demo`,
    );
  });
});

describe("every other failure before the scripts", () => {
  it("lands on a code the page says, never in place", () => {
    expect(pilotRefusedAt(null)).toBe("/?piloto=fallo#demo");
    expect(pilotRefusedAt({ reason: "failed" })).toBe("/?piloto=fallo#demo");
    expect(pilotRefusedAt({ reason: "limited" })).toBe(
      "/?piloto=limitado#demo",
    );
    expect(pilotRefusedAt({ reason: "in_flight" })).toBe(
      "/?piloto=encamino#demo",
    );
    expect(pilotRefusedAt({ fieldErrors: { nombre: "?" } })).toBe(
      "/?piloto=fallo#demo",
    );
    for (const code of ["fallo", "limitado", "encamino"])
      expect(Object.keys(PILOT_REFUSED)).toContain(code);
  });
});

describe("the page after the 303", () => {
  const sent = async (enviado: string | undefined) =>
    renderToStaticMarkup(
      (await PilotSent({
        searchParams: Promise.resolve({ enviado }),
      })) ?? null,
    );

  it("shows the sent state to the sender: the link and the cookie", async () => {
    request.jar.set(PILOT_SENT_COOKIE, { value: "1" });
    expect(await sent("1")).toContain(
      "Le escribimos por WhatsApp en un máximo de 2 días hábiles.",
    );
  });

  it("shows the form to anyone else who opens the link", async () => {
    expect(await sent("1")).toBe("");
  });

  it("shows the form to the sender on the plain page: another send is possible", async () => {
    request.jar.set(PILOT_SENT_COOKIE, { value: "1" });
    expect(await sent(undefined)).toBe("");
  });

  it("says each field's problem at that field, in the form's words", async () => {
    const at = async (name: "whatsapp" | "nombre", campos: string) =>
      renderToStaticMarkup(
        (await PilotFieldError({
          name,
          searchParams: Promise.resolve({ campos }),
        })) ?? null,
      );
    expect(await at("whatsapp", "nombre.vacio,whatsapp.fijo")).toBe(
      '<span id="err-whatsapp" class="err">Ese número es fijo. El piloto se coordina por WhatsApp, así que necesitamos un celular: 8 dígitos que empiezan con 5, 6, 7 u 8.</span>',
    );
    expect(await at("nombre", "nombre.vacio")).toContain("Escriba su nombre.");
    // A code the page does not know says nothing.
    expect(await at("nombre", "nombre.<script>")).toBe("");
  });
});

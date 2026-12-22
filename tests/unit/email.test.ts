import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PilotRecord } from "@/server/modules/pilot/submit";

// Every email the app sends: from MechaBoard, and a reply goes to the public contact address.
const sent = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (m: Record<string, unknown>) => {
        sent.push(m);
        return { error: null };
      },
    };
  },
}));
const { sendInvitationEmail } = await import("@/server/email/invitation");
const { pilotDeps } = await import("@/server/modules/pilot/deps");
const { sendShopInvitationEmail, sendShopInvitationNotice } =
  await import("@/server/email/shop-invitation");
const { sendLinkCodeEmail } = await import("@/server/email/link-code");

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  sent.length = 0;
});

function real() {
  delete process.env.PILOT_FAKE;
  process.env.RESEND_API_KEY = "re_test";
  process.env.LEAD_NOTIFY_EMAIL = "avisos@example.com";
  process.env.APP_EMAIL_FROM = "hola@mechaboard.com";
}

const envelope = {
  from: "MechaBoard <hola@mechaboard.com>",
  replyTo: "contacto@mechaboard.com",
};

describe("every email the app sends", () => {
  it("an invitation", async () => {
    real();
    await sendInvitationEmail({
      to: "nandu@example.com",
      shopName: "Taller Ñ",
      roleLabel: "mecánico",
      inviterName: "Ñandú",
      link: "https://www.mechaboard.com/invitacion/abc",
      expiresAt: new Date(),
    });
    expect(sent).toEqual([expect.objectContaining(envelope)]);
  });

  it("the pilot form's notice", async () => {
    real();
    await pilotDeps("hash").notify({
      nombre: "Ñandú",
      taller: "Taller Ñ",
      whatsapp: "8123-4567",
      mecanicos: "3-5",
      consentAt: new Date(),
      privacyVersion: 1,
    } as unknown as PilotRecord);
    expect(sent).toEqual([expect.objectContaining(envelope)]);
    // The copy says when it goes (/privacidad v1.4).
    expect(sent[0]).toMatchObject({
      subject: "Nuevo taller piloto: Taller Ñ",
      text: expect.stringContaining(
        "Borre este correo cuando ya no lo necesite",
      ),
    });
  });

  it("an invitation to open a shop: the address it works with, when it ends, and whom to ask", async () => {
    real();
    await sendShopInvitationEmail({
      to: "marta.nunez@example.com",
      personName: "Marta Ñúñez",
      shopName: "Taller <Ñandú>",
      link: "https://www.mechaboard.com/registro/abc",
      expiresAt: new Date("2026-12-17T18:00:00Z"),
    });
    expect(sent).toEqual([expect.objectContaining(envelope)]);
    expect(sent[0]).toMatchObject({
      to: "marta.nunez@example.com",
      subject: "Guillermo le invita a abrir Taller <Ñandú> en MechaBoard",
      text: expect.stringContaining("marta.nunez@example.com"),
    });
    const html = String(sent[0].html);
    expect(html).toContain("Taller &lt;Ñandú&gt;");
    expect(html).toContain("Abrir mi taller");
    expect(html).toContain("17 de diciembre de 2026");
    expect(html).toContain("8559-0193");
    expect(String(sent[0].text)).toContain(
      "https://www.mechaboard.com/registro/abc",
    );
  });

  it("an existing account's invitation: for another shop, with no name and no «sus datos»", async () => {
    real();
    await sendShopInvitationEmail({
      to: "marta.nunez@example.com",
      personName: null,
      shopName: "Taller Ñandú Dos",
      link: "https://www.mechaboard.com/registro/abc",
      expiresAt: new Date("2026-12-17T18:00:00Z"),
    });
    expect(sent[0]).toMatchObject({
      subject:
        "Guillermo le invita a abrir otro taller en MechaBoard: Taller Ñandú Dos",
    });
    for (const body of [String(sent[0].html), String(sent[0].text)]) {
      expect(body).toContain("otro taller");
      expect(body).toContain("Taller Ñandú Dos");
      expect(body).not.toContain("sus datos");
      expect(body).not.toContain("null");
    }
    expect(String(sent[0].html)).toContain("Abrir mi otro taller");
  });

  it("the admin's notice of each invitation sent: the address masked, never the link", async () => {
    real();
    await sendShopInvitationNotice({
      to: "guillermo@example.com",
      invitee: "marta.nunez@example.com",
      shopName: "Taller Ñandú",
      resent: false,
    });
    expect(sent).toEqual([expect.objectContaining(envelope)]);
    expect(sent[0]).toMatchObject({
      to: "guillermo@example.com",
      subject: "Se mandó una invitación para abrir Taller Ñandú",
    });
    const all = `${String(sent[0].html)}${String(sent[0].text)}`;
    expect(all).toContain("m•••@example.com");
    expect(all).not.toContain("marta.nunez");
    expect(all).not.toContain("/registro/");
  });

  it("a link's code, on Vercel: from «<taller> vía MechaBoard», the code in the body only, how long it lasts, and no link (F2-J4)", async () => {
    real();
    process.env.VERCEL_ENV = "preview";
    await sendLinkCodeEmail({
      to: "dora@example.com",
      shopName: 'Taller "Ñandú" <Sur>',
      code: "048213",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: "Taller Ñandú Sur vía MechaBoard <hola@mechaboard.com>",
      to: "dora@example.com",
      subject: 'Su código para ver la recepción en Taller "Ñandú" <Sur>',
    });
    expect(String(sent[0].subject)).not.toMatch(/\d/);
    for (const body of [String(sent[0].html), String(sent[0].text)]) {
      expect(body).toContain("048213");
      expect(body).toContain("Vence en 10 minutos y sirve una sola vez.");
      expect(body).toContain("Nadie puede ver la recepción sin este código.");
      expect(body).not.toMatch(/https?:|<a\b|www\./);
    }
  });

  it("a shop's name with a comma, a period or a colon goes quoted, or the sender would read as two addresses (F2-J4)", async () => {
    real();
    process.env.VERCEL_ENV = "preview";
    await sendLinkCodeEmail({
      to: "dora@example.com",
      shopName: "Taller Mora, S.A.: frenos; (Sur) @ \\ casa\r\nBcc: x",
      code: "048213",
    });
    expect(sent[0].from).toBe(
      '"Taller Mora, S.A.: frenos; (Sur) @  casa Bcc: x vía MechaBoard" <hola@mechaboard.com>',
    );
  });

  it("a link's code off Vercel goes to the test mailbox, never to Resend; without one it is not sent", async () => {
    real();
    delete process.env.VERCEL_ENV;
    process.env.MAILPIT_URL = "http://127.0.0.1:25324";
    const posted: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      posted.push({ url: String(url), body: JSON.parse(String(init.body)) });
      return new Response("{}");
    });
    try {
      const mail = {
        to: "dora@example.com",
        shopName: "Taller Ñ",
        code: "550011",
      };
      await sendLinkCodeEmail(mail);
      expect(sent).toEqual([]);
      expect(posted).toHaveLength(1);
      expect(posted[0].url).toBe("http://127.0.0.1:25324/api/v1/send");
      expect(posted[0].body).toMatchObject({
        From: { Name: "Taller Ñ vía MechaBoard" },
        To: [{ Email: "dora@example.com" }],
      });
      delete process.env.MAILPIT_URL;
      await expect(sendLinkCodeEmail(mail)).rejects.toThrow("MAILPIT_URL");
      await expect(
        sendLinkCodeEmail({ ...mail, to: "no-llega@example.com" }),
      ).rejects.toThrow();
      expect(posted).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// E3: a long link or address wraps at its punctuation; `break-all` cut them anywhere, words included.
describe("long links and addresses in the emails", () => {
  const link = "https://www.mechaboard.com/registro/abc-DEF_123";
  const all = async () => {
    real();
    await sendInvitationEmail({
      to: "nandu@example.com",
      shopName: "Taller Ñ",
      roleLabel: "mecánico",
      inviterName: "Ñandú",
      link: "https://www.mechaboard.com/invitacion/abc",
      expiresAt: new Date(),
    });
    await sendShopInvitationEmail({
      to: "marta.nunez@example.com",
      personName: "Marta Ñúñez",
      shopName: "Taller Ñandú",
      link,
      expiresAt: new Date(),
    });
    await sendShopInvitationNotice({
      to: "guillermo@example.com",
      invitee: "marta.nunez@example.com",
      shopName: "Taller Ñandú",
      resent: true,
    });
    return sent.map((m) => String(m.html));
  };

  it("never use break-all, in the app's emails or the code email", async () => {
    for (const html of await all()) expect(html).not.toMatch(/break-all/);
    const code = readFileSync(
      join(__dirname, "../../supabase/auth/templates/code.html"),
      "utf8",
    );
    expect(code).not.toMatch(/break-all/);
  });

  it("break a link after its scheme and before each slash, dot or sign, and keep it whole in its href", async () => {
    const [, shop] = await all();
    expect(shop).toContain(
      ">https:<wbr>//www<wbr>.mechaboard<wbr>.com<wbr>/registro<wbr>/abc-DEF_123</a>",
    );
    expect(shop).toContain(`href="${link}"`);
    expect(shop).toContain("overflow-wrap: anywhere");
    // A client that ignores "anywhere" still wraps the token, long and without a break.
    expect(shop).toContain("word-wrap: break-word");
  });

  it("break an address before its @ and its dots", async () => {
    const [, shop] = await all();
    expect(shop).toContain("marta<wbr>.nunez<wbr>@example<wbr>.com");
  });
});

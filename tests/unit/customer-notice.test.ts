import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";
import { customerNotice, NOTICE } from "@/lib/customer-notice";
import {
  REMEMBER_DAYS,
  SESSION_COOKIE,
  SESSION_MINUTES,
} from "@/server/modules/receptions/link-access";

// The shop's notice to its customers (docs/f2.md, R14, F2-K): one template, each shop's name and phone.
const shop = { name: "Taller Ñandú", phone: "8888-7777" };
const parts = customerNotice(shop);
const text = parts.flatMap((p) => [p.title, ...p.lines]).join("\n");

describe("the customer's privacy notice", () => {
  it("is version 1.1", () => {
    expect(NOTICE).toEqual({
      version: "1.1",
      date: "23 de diciembre de 2026",
    });
  });

  it("answers each question the law asks, in order", () => {
    expect(parts.map((p) => p.title)).toEqual([
      "Quién es responsable de sus datos",
      "Qué guarda el taller",
      "Para qué",
      "Quién los ve",
      "Dónde se guardan",
      "Si abre su recepción con un enlace",
      "Cuánto tiempo",
      "Sus derechos",
    ]);
  });

  it("names the shop as who answers, with its phone, and the brand as who keeps them for it", () => {
    expect(parts[0].lines.join(" ")).toContain("Taller Ñandú");
    expect(parts[0].lines.join(" ")).toContain("8888-7777");
    expect(parts[0].lines.join(" ")).toContain(
      `con ${brand.name}, que los guarda por encargo del taller`,
    );
    expect(parts.at(-1)!.lines.join(" ")).toContain("8888-7777");
  });

  it("says the transfer out of the country and who receives it (R13)", () => {
    expect(text).toContain("Estados Unidos");
    for (const who of ["Supabase", "Vercel", "Resend"])
      expect(text).toContain(who);
  });

  // The link's times and cookie are the code's own (R10).
  it("says the link's code, session and cookie as the code has them", () => {
    expect(text).toContain(`${SESSION_MINUTES} minutos`);
    expect(text).toContain(
      `${REMEMBER_DAYS} días si marca «Recordar este dispositivo»`,
    );
    expect(text).toContain(SESSION_COOKIE);
    // It goes only when they ask for it.
    expect(text).toContain("si usted toca «Enviarme el código»");
  });

  it("says what an erasure leaves, for whom and until when, and when the data ends on its own (R15, R16)", () => {
    expect(text).toContain("se borran de una vez");
    expect(text).toContain("Lo que usted reportó, las notas de cada recepción");
    expect(text).toContain("12 meses");
    expect(text).toContain("roles Dueño y Administración");
    // R15 (F2-K2): 5 years, the shop's notice, 30 days.
    expect(text).toContain(
      "Si pasan 5 años sin una recepción suya, el taller recibe un aviso: si en 30 días no decide conservarlos un año más, se borran solos.",
    );
  });

  it("names PRODHAB beside the shop", () => {
    expect(parts.at(-1)!.lines.join(" ")).toContain("PRODHAB");
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";
import { HistoryList } from "@/app/(app)/app/ajustes/equipo/history";

// A line's words, without its markup.
const shown = (html: string) => html.split(/<[^>]*>/).join("");

// Each line of the team's history names roles in general (no one's form is known there).
const at = new Date("2026-12-02T15:00:00Z");
const line = (e: Record<string, unknown>, team = false) =>
  renderToStaticMarkup(
    createElement(HistoryList, {
      Day: "h2",
      team,
      events: [
        {
          id: "1",
          actorId: "a",
          subjectId: "s",
          actorName: "Ana",
          subjectName: "Sofía",
          fromRole: null,
          toRole: null,
          detail: null,
          createdAt: at,
          ...e,
        } as never,
      ],
    }),
  );

// A link's text and address, its attributes in any order.
const links = (html: string) =>
  [...html.matchAll(/<a [^>]*?href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [
    m[2],
    m[1],
  ]);

describe("history lines", () => {
  it.each([
    [
      {
        action: "member.role_changed",
        fromRole: "mechanic",
        toRole: "reception",
      },
      "Ana cambió a Sofía del rol Mecánico al rol Recepción.",
    ],
    [
      {
        action: "member.role_changed",
        subjectId: "a",
        fromRole: "owner",
        toRole: "admin",
      },
      "Ana pasó del rol Dueño al rol Administración.",
    ],
    [
      { action: "member.added", toRole: "mechanic" },
      "Ana agregó a Sofía con el rol Mecánico.",
    ],
    [
      { action: "member.removed", fromRole: "reception" },
      "Ana quitó del taller a Sofía (rol Recepción).",
    ],
    [
      { action: "member.left", fromRole: "admin" },
      "Sofía salió del taller (rol Administración).",
    ],
    [
      { action: "invitation.created", toRole: "mechanic" },
      "Ana creó un enlace de invitación con el rol Mecánico.",
    ],
    [
      {
        action: "invitation.created",
        toRole: "admin",
        detail: "x@example.com",
      },
      "Ana invitó por correo a x@example.com con el rol Administración.",
    ],
    [
      { action: "invitation.revoked", toRole: "reception" },
      "Ana revocó una invitación con el rol Recepción.",
    ],
  ])("%j", (event, text) => {
    expect(line(event)).toContain(
      `<span class="min-w-0 break-words">${text}</span>`,
    );
  });

  // Group 4 of F2-E2: a member's name links to their row in Equipo.
  it("links current members to their row in Equipo for those who see it", () => {
    expect(
      links(line({ action: "member.added", toRole: "mechanic" }, true)),
    ).toEqual([
      ["Ana", "/app/ajustes/equipo#persona-a"],
      ["Sofía", "/app/ajustes/equipo#persona-s"],
    ]);
    expect(links(line({ action: "member.added", toRole: "mechanic" }))).toEqual(
      [],
    );
  });
  it("leaves as text one who left and a change outside the app", () => {
    const html = line(
      { action: "member.removed", fromRole: "reception", subjectName: null },
      true,
    );
    expect(shown(html)).toContain(
      "Ana quitó del taller a alguien que ya no está (rol Recepción).",
    );
    expect(links(html)).toEqual([["Ana", "/app/ajustes/equipo#persona-a"]]);
    expect(
      links(
        line(
          {
            action: "shop.updated",
            actorId: null,
            actorName: null,
            detail: "name",
          },
          true,
        ),
      ),
    ).toEqual([]);
  });
});

// F2-H3: a staff action on a reception is the shop's record's, never a value or the reason.
describe("a reception's lines in Equipo's history", () => {
  const vehicle = { id: "v", plate: "BÑR482", noPlate: false };
  const reception = { id: "r", number: 142 };
  const at = { subjectId: null, subjectName: null, vehicle };
  it.each([
    [
      { action: "reception.corrected", reception, detail: "reported,odometer" },
      "Ana corrigió la recepción R-0142 del vehículo BÑR-482: lo que dice el cliente y el kilometraje.",
    ],
    [
      {
        action: "reception.corrected",
        reception,
        detail: "brought_by,fuel,promise",
      },
      "Ana corrigió la recepción R-0142 del vehículo BÑR-482: quién lo trae, el combustible y la fecha estimada.",
    ],
    [
      { action: "reception.estimated", reception },
      "Ana anotó la fecha estimada de la recepción R-0142 del vehículo BÑR-482.",
    ],
    [
      { action: "reception.voided", reception },
      "Ana anuló la recepción R-0142 del vehículo BÑR-482.",
    ],
    [
      { action: "reception.replaced", detail: "reported,fuel,damages" },
      "Ana guardó lo suyo sobre lo que otra persona había guardado en la recepción en curso del vehículo BÑR-482: lo que dice el cliente, el combustible y los daños.",
    ],
    [
      { action: "reception.discarded" },
      "Ana descartó la recepción en curso del vehículo BÑR-482.",
    ],
    [
      { action: "reception.erased" },
      "Ana descartó la recepción en curso del vehículo BÑR-482 al borrar los datos de su cliente.",
    ],
    [
      { action: "reception.expired", actorId: null, actorName: null },
      `${brand.name} descartó la recepción en curso del vehículo BÑR-482: pasó 7 días sin cambios.`,
    ],
    [
      { action: "reception.discarded", vehicle: null },
      "Ana descartó la recepción en curso de un vehículo.",
    ],
  ])("%j", (event, text) => {
    expect(shown(line({ ...at, ...event }))).toContain(text);
  });

  it("links the reception and the vehicle, and its actor for those who see Equipo", () => {
    expect(
      links(
        line(
          {
            ...at,
            action: "reception.corrected",
            reception,
            detail: "reported",
          },
          true,
        ),
      ),
    ).toEqual([
      ["Ana", "/app/ajustes/equipo#persona-a"],
      ["R-0142", "/app/recepciones/r"],
      ["BÑR-482", "/app/vehiculos/v"],
    ]);
  });
});

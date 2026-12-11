import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistoryList } from "@/app/(app)/app/ajustes/equipo/history";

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
  const links = (html: string) =>
    [...html.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [
      m[2],
      m[1],
    ]);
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
    expect(html.replace(/<[^>]+>/g, "")).toContain(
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

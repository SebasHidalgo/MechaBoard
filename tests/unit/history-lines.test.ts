import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistoryList } from "@/app/(app)/app/ajustes/equipo/history";

// Each line of the team's history names roles in general (no one's form is known there).
const at = new Date("2026-12-02T15:00:00Z");
const line = (e: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(HistoryList, {
      Day: "h2",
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
});

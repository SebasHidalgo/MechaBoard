import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { registroSentence } from "@/app/(app)/admin/(panel)/registro/sentence";
import { HistoryList } from "@/app/(app)/app/ajustes/equipo/history";
import { trailLine, vehicleTrailLine } from "@/lib/customer-display";
import type { Line } from "@/lib/line";

// docs/deploy.md §5.1: for a while the database is newer than the code, and writes events and fields the code has no words for.
const said = (l: Line) =>
  l.map((p) => (typeof p === "string" ? p : p.text)).join("");
const markup = (html: string) => html.split(/<[^>]*>/).join("");
const at = {
  actorId: "a",
  actorName: "Ana",
  subjectId: null,
  subjectName: null,
  fromRole: null,
  toRole: null,
  detail: null,
  vehicle: null,
  customer: { name: "Luis" },
  other: null,
  createdAt: new Date("2026-12-02T15:00:00Z"),
};
const inEquipo = (e: object) =>
  markup(
    renderToStaticMarkup(
      createElement(HistoryList, {
        Day: "h2",
        team: false,
        events: [{ id: "1", ...at, ...e } as never],
      }),
    ),
  );
const inRegistro = (e: object) =>
  markup(
    renderToStaticMarkup(
      createElement("p", null, registroSentence({ ...at, ...e } as never)),
    ),
  );
const PLACES: Record<string, (e: { action: string }) => string> = {
  Historial: inEquipo,
  Registro: inRegistro,
  "a customer's trail": (e) => said(trailLine({ ...at, ...e })),
  "a vehicle's trail": (e) => said(vehicleTrailLine({ ...at, ...e })),
};

const UNKNOWN = "Ana hizo un cambio que esta página todavía no sabe nombrar.";

it.each(Object.keys(PLACES))(
  "%s says an event it doesn't know in words, never by its key",
  (place) => {
    for (const action of ["customer.merged", "reception.moved", "catalog.x"]) {
      const words = PLACES[place]({ action });
      expect(words).toContain(UNKNOWN);
      expect(words).not.toContain(action);
    }
  },
);

it("a change to a field it doesn't know names the ones it does, and never the key", () => {
  expect(
    inEquipo({ action: "shop.updated", detail: "name,opening_hours,logo" }),
  ).toContain("Ana cambió el nombre y otro dato del taller.");
  expect(
    said(trailLine({ ...at, action: "customer.updated", detail: "birthday" })),
  ).toBe("Ana cambió otro dato.");
  expect(
    said(
      vehicleTrailLine({ ...at, action: "vehicle.updated", detail: "doors" }),
    ),
  ).toBe("Ana cambió otro dato.");
});

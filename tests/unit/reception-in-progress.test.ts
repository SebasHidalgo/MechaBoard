import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InProgress } from "@/app/(app)/app/recibir/parts";
import { IN_PROGRESS_MAX } from "@/lib/reception";

// F2-F: «En curso» lists the latest drafts; at its cap it says so, and how to find another.
const drafts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    step: 2,
    updatedAt: new Date("2026-12-11T15:00:00Z"),
    by: "Ana Ñ",
    vehicle: { plate: `BÑR${String(100 + i)}`, noPlate: false, line: "Toyota" },
    owner: { name: "Beto Ñ" },
  }));
const html = (n: number) =>
  renderToStaticMarkup(
    createElement(InProgress, {
      shopId: "00000000-0000-4000-8000-00000000000a",
      since: 0,
      drafts: drafts(n),
    }),
  );
const CAPPED = `Se muestran las ${IN_PROGRESS_MAX} más recientes.`;

describe("«En curso»", () => {
  it("lists the drafts with nothing more while there are fewer than its cap", () => {
    expect(html(3)).not.toContain(CAPPED);
  });

  it("says, at its cap, that it shows the latest, and that the plate finds any other", () => {
    expect(html(IN_PROGRESS_MAX)).toContain(
      `${CAPPED} Busque la placa para seguir con otra.`,
    );
  });
});

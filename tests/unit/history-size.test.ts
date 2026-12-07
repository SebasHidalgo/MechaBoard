import { describe, expect, it } from "vitest";
import { HISTORY_CAP, historySize } from "@/shared/history";

// E3: Historial shows 5, 10, 15, 20 or «Todos» per page, 5 when the address asks for anything else.
describe("Historial's page size, from ?mostrar=", () => {
  it.each([
    ["5", 5],
    ["10", 10],
    ["15", 15],
    ["20", 20],
    ["todos", "todos"],
  ])("takes %s", (raw, size) => {
    expect(historySize(raw)).toBe(size);
  });

  it.each([undefined, "", "7", "50", "100", "TODOS", "all", "05", " 10", "-5"])(
    "falls back to 5 for %j",
    (raw) => {
      expect(historySize(raw)).toBe(5);
    },
  );

  it("falls back to 5 for a repeated parameter", () => {
    expect(historySize(["10", "20"])).toBe(5);
  });

  it("caps «Todos» high above what a pilot shop writes", () => {
    expect(HISTORY_CAP).toBe(1000);
  });
});

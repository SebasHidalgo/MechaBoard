import { describe, expect, it } from "vitest";
import { EMPTY, fromSearch } from "@/app/(app)/app/clientes/values";

// «Cliente nuevo» starts from the search (F2-F2): a field filled only when what was typed is clearly that.
describe("fromSearch", () => {
  it.each([
    ["Rosa Ñ", { name: "Rosa Ñ" }],
    ["  mora  ", { name: "mora" }],
    ["8888-1234", { phone: "8888-1234" }],
    ["2290 1111", { phone: "2290 1111" }],
    ["+1 305 555 0100", { phone: "+1 305 555 0100" }],
    ["1-0234-0567", { idType: "cedula_fisica", idNumber: "1-0234-0567" }],
    ["102340567", { idType: "cedula_fisica", idNumber: "102340567" }],
    ["3-101-123456", { kind: "company", companyId: "3-101-123456" }],
    ["155812345678", { idType: "dimex", idNumber: "155812345678" }],
  ])("%s fills %o", (typed, filled) => {
    expect(fromSearch(typed)).toEqual({ ...EMPTY, ...filled });
  });

  it.each(["", "   ", "8812", "12-34", "1234567890123"])(
    "%o is no field's for sure: the form starts empty",
    (typed) => {
      expect(fromSearch(typed)).toEqual(EMPTY);
    },
  );
});

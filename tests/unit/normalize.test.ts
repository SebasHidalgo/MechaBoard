import { describe, expect, it } from "vitest";
import {
  idNumberKey,
  phoneE164,
  phoneLine,
  plateKey,
  vinKey,
} from "@/lib/normalize";
import {
  FREE_PLATES,
  ID_NUMBERS,
  PHONE_LINES,
  PHONES,
  PLATES,
  VINS,
} from "../support/normalize-cases";

describe("plateKey: Costa Rican plates (R5), as typed", () => {
  it.each(PLATES)("%j → %j", (typed, stored) => {
    expect(plateKey(typed)).toBe(stored);
  });

  it.each(FREE_PLATES)("without a plate, %j → %j", (typed, stored) => {
    expect(plateKey(typed, true)).toBe(stored);
  });
});

describe("phoneE164: a phone, landline or mobile (R1, amendment 2)", () => {
  it.each(PHONES)("%j → %j", (typed, stored) => {
    expect(phoneE164(typed)).toBe(stored);
  });
});

describe("phoneLine: a stored phone's line, by SUTEL's plan (F2-D2)", () => {
  it.each(PHONE_LINES)("%j → %s", (stored, line) => {
    expect(phoneLine(stored)).toBe(line);
  });
});

describe("idNumberKey: identification by its type (R1)", () => {
  it.each(ID_NUMBERS)("%s %j → %j", (type, typed, stored) => {
    expect(idNumberKey(type, typed)).toBe(stored);
  });
});

describe("vinKey: a VIN, however it was copied", () => {
  it.each(VINS)("%j → %j", (typed, stored) => {
    expect(vinKey(typed)).toBe(stored);
  });
});

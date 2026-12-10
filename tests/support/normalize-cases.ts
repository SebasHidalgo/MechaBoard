import type { IdType } from "@/lib/customers";
import type { PhoneLine } from "@/lib/normalize";

// What each normalizer must answer, held by the unit tests and, for the database's twins, by tests/db/normalize-parity.test.ts.

export const PLATES: [typed: string, stored: string | null][] = [
  ["bñr482", "BÑR482"],
  ["BÑR 482", "BÑR482"],
  ["bñr-482", "BÑR482"],
  ["  abc-123 ", "ABC123"],
  ["123456", "123456"],
  ["MOT 123ABC", "MOT123ABC"],
  ["MOT-123456", "MOT123456"],
  ["TSJ 1234", "TSJ1234"],
  ["CL 123456", "CL123456"],
  ["C-123456", "C123456"],
  ["CD 123", "CD123"],
  ["VH.1234", "VH1234"],
  ["1234567890", "1234567890"],
  ["abc 123", "ABC123"],
  ["", null],
  ["ABCDEF", null],
  ["12345678901", null],
  ["AB$123", null],
  ["ÁBC123", null],
  ["straße1", null],
  ["ıbc123", null],
];

export const FREE_PLATES: [typed: string, stored: string | null][] = [
  ["abc 1234 pa", "ABC1234PA"],
  ["TEMPORAL", "TEMPORAL"],
  ["A".repeat(21), null],
  ["--", null],
];

export const PHONES: [typed: string, stored: string | null][] = [
  ["8888-1234", "+50688881234"],
  ["8888 1234", "+50688881234"],
  ["88881234", "+50688881234"],
  ["2222-3333", "+50622223333"],
  ["+506 8888-1234", "+50688881234"],
  ["506 8888 1234", "+50688881234"],
  ["00506 8888 1234", "+50688881234"],
  ["(506) 8888-1234", "+50688881234"],
  ["+1 (305) 555-1234", "+13055551234"],
  ["+52 55 1234 5678", "+525512345678"],
  ["\t8888.1234\n", "+50688881234"],
  ["1234-5678", null],
  ["9888-1234", null],
  ["888-1234", null],
  ["+506 888 1234", null],
  ["+506 8888 12345", null],
  ["+0123456789", null],
  ["13055551234", null],
  ["8888-12a4", null],
  ["8888-１234", null],
  ["", null],
];

// A stored phone's line by SUTEL's plan (docs/f2.md, F2-D2): 2 and 4 fixed, 5 to 8 mobile, the rest unknown.
export const PHONE_LINES: [stored: string, line: PhoneLine][] = [
  ["+50622223333", "landline"],
  ["+50640001234", "landline"],
  ["+50650001234", "mobile"],
  ["+50660001234", "mobile"],
  ["+50670001234", "mobile"],
  ["+50688881234", "mobile"],
  ["+50630001234", "unknown"],
  ["+13055551234", "unknown"],
  ["+525512345678", "unknown"],
  ["+50212345678", "unknown"],
];

export const ID_NUMBERS: [
  type: IdType,
  typed: string,
  stored: string | null,
][] = [
  ["cedula_fisica", "1-0234-0567", "102340567"],
  ["cedula_fisica", "102340567", "102340567"],
  ["cedula_fisica", "1 0234 0567", "102340567"],
  ["cedula_fisica", "1-234-567", "102340567"],
  ["cedula_fisica", "01-0234-0567", "102340567"],
  ["cedula_fisica", "0102340567", "102340567"],
  ["cedula_fisica", "1-02340-567", "102340567"],
  ["cedula_juridica", "3-101-123456", "3101123456"],
  ["cedula_juridica", "3101123456", "3101123456"],
  ["dimex", "155812345678", "155812345678"],
  ["dimex", "15581234567", "15581234567"],
  ["nite", "3-005-123456", "3005123456"],
  ["passport", "a1234567", "A1234567"],
  ["passport", "P-123 456", "P123456"],
  ["cedula_fisica", "1-0234-05678", null],
  ["cedula_fisica", "012345678", null],
  ["cedula_fisica", "10234056", null],
  ["cedula_juridica", "3-101-12345", null],
  ["dimex", "1558123456", null],
  ["dimex", "1558123456789", null],
  ["nite", "300512345", null],
  ["passport", "AB", null],
  ["passport", "ÑAB123", null],
  ["passport", "straße1", null],
  ["passport", "A".repeat(21), null],
];

export const VINS: [typed: string, stored: string | null][] = [
  ["1hgcm82633a004352", "1HGCM82633A004352"],
  ["1HG-CM826 33A.004352", "1HGCM82633A004352"],
  ["  JTDBR32E720012345 ", "JTDBR32E720012345"],
  ["(JTDBR32E7)20012345", "JTDBR32E720012345"],
  ["1HGCM82633A00435", null],
  ["1HGCM82633A0043521", null],
  ["1HGCM82633A00435O", null],
  ["1HGCM82633A00435I", null],
  ["1HGCM82633A00435Q", null],
  ["1HGCM82633A0043_2", null],
  ["1hgcm82633a0043ß", null],
  // The database's upper() knows more letters than ASCII: ſ would become S.
  ["1HGCM82633A00435ſ", null],
  // A vertical tab is no separator, on either side.
  ["1HGCM82633A004\v352", null],
  ["", null],
];

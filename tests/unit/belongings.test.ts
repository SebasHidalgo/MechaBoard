import { describe, expect, it } from "vitest";
import {
  BELONGING_ITEMS,
  BELONGINGS_NOTE,
  BELONGINGS_NOTE_MAX,
  BELONGINGS_OTHER_MAX,
  belongingError,
  belongingFields,
  belongingsFrom,
  belongingsKey,
  belongingsOf,
  belongingsShown,
  belongingsText,
  isBelongingField,
  saysBelongingError,
  itemField,
  NOTHING_LEFT,
  OTHER_TEXT,
  qtyField,
  storedBelongings,
  typedBelongings,
} from "@/lib/belongings";

// Step 6's belongings (docs/f2.md, R8; F2-G2): the items, and a form read as the database stores it.

const on = (...ids: string[]) =>
  Object.fromEntries(ids.map((id) => [itemField(id), "1"]));

describe("the items", () => {
  it("are docs/f2.md's, each once and with its own words; two are counted", () => {
    expect(BELONGING_ITEMS.map((i) => i.id)).toEqual([
      "spare_tire",
      "jack",
      "tools",
      "radio",
      "documents",
      "child_seat",
      "valuables",
      "other",
    ]);
    expect(new Set(BELONGING_ITEMS.map((i) => i.label)).size).toBe(8);
    expect(BELONGING_ITEMS.filter((i) => i.counted).map((i) => i.id)).toEqual([
      "spare_tire",
      "child_seat",
    ]);
  });
});

describe("a step's form", () => {
  it("is required (R8, F2-H3): nothing chosen is refused at «No deja nada»", () => {
    const missing = { codes: [`${NOTHING_LEFT}.falta`] };
    expect(belongingsOf({})).toEqual(missing);
    expect(
      belongingsOf({ [qtyField("spare_tire")]: "3", [OTHER_TEXT]: "Lentes" }),
    ).toEqual(missing);
    expect(belongingError(`${NOTHING_LEFT}.falta`)).toEqual([
      NOTHING_LEFT,
      "Marque al menos una pertenencia, o marque «No deja nada».",
    ]);
  });

  it("is «No deja nada» as an empty list", () => {
    expect(belongingsOf({ [NOTHING_LEFT]: "1" })).toEqual({
      belongings: [],
      note: null,
    });
  });

  it("reads each item in the list's order: how many of a counted one (one when not said), the person's own words trimmed", () => {
    expect(
      belongingsOf({
        ...on("other", "tools", "child_seat", "spare_tire"),
        [qtyField("spare_tire")]: " 2 ",
        [qtyField("tools")]: "5",
        [OTHER_TEXT]: "  Lentes de sol ",
      }),
    ).toEqual({
      belongings: [
        { item: "spare_tire", qty: 2 },
        { item: "tools" },
        { item: "child_seat", qty: 1 },
        { item: "other", text: "Lentes de sol" },
      ],
      note: null,
    });
  });

  it("refuses «Otro» without its words at its field, alone or beside another item (F2-I)", () => {
    expect(belongingsOf({ ...on("other"), [OTHER_TEXT]: "  " })).toEqual({
      codes: [`${OTHER_TEXT}.falta`],
    });
    expect(belongingError(`${OTHER_TEXT}.falta`)).toEqual([
      OTHER_TEXT,
      "Escriba qué más deja, o quite «Otro».",
    ]);
    expect(belongingsOf({ ...on("other"), ...on("jack") })).toEqual({
      codes: [`${OTHER_TEXT}.falta`],
    });
    expect(belongingsOf({ ...on("other"), [NOTHING_LEFT]: "1" })).toEqual({
      codes: [`${NOTHING_LEFT}.ambos`],
    });
  });

  it("asks for an item or «No deja nada» when nothing is marked, a note alone included", () => {
    expect(belongingsOf({})).toEqual({ codes: [`${NOTHING_LEFT}.falta`] });
    expect(belongingsOf({ [BELONGINGS_NOTE]: "Todo bien." })).toEqual({
      codes: [`${NOTHING_LEFT}.falta`],
    });
  });

  it("takes the note with items and with «No deja nada», its line breaks as one kind; never alone", () => {
    expect(
      belongingsOf({
        ...on("jack"),
        [BELONGINGS_NOTE]: " En la cajuela\r\ny bajo el asiento ",
      }),
    ).toEqual({
      belongings: [{ item: "jack" }],
      note: "En la cajuela\ny bajo el asiento",
    });
    expect(
      belongingsOf({ [NOTHING_LEFT]: "1", [BELONGINGS_NOTE]: "Sacó todo" }),
    ).toEqual({ belongings: [], note: "Sacó todo" });
    expect(belongingsOf({ [BELONGINGS_NOTE]: "Solo esto" })).toEqual({
      codes: [`${NOTHING_LEFT}.falta`],
    });
  });

  it("refuses, at its field, a count out of 1 to 9, words or a note too long, and items with «No deja nada»", () => {
    for (const qty of ["0", "10", "1.5", "dos", "-1"])
      expect(
        belongingsOf({ ...on("spare_tire"), [qtyField("spare_tire")]: qty }),
        qty,
      ).toEqual({ codes: ["qty_spare_tire"] });
    expect(
      belongingsOf({
        ...on("other"),
        [OTHER_TEXT]: "x".repeat(BELONGINGS_OTHER_MAX + 1),
        [BELONGINGS_NOTE]: "ñ".repeat(BELONGINGS_NOTE_MAX + 1),
      }),
    ).toEqual({ codes: [OTHER_TEXT, BELONGINGS_NOTE] });
    expect(
      belongingsOf({
        ...on("other"),
        [OTHER_TEXT]: "😀".repeat(BELONGINGS_OTHER_MAX),
        [BELONGINGS_NOTE]: "😀".repeat(BELONGINGS_NOTE_MAX),
      }),
    ).toMatchObject({ note: "😀".repeat(BELONGINGS_NOTE_MAX) });
    expect(belongingsOf({ ...on("jack"), [NOTHING_LEFT]: "1" })).toEqual({
      codes: ["nothingLeft.ambos"],
    });
    expect(
      belongingsOf({
        ...on("child_seat"),
        [qtyField("child_seat")]: "44",
        [NOTHING_LEFT]: "1",
      }),
    ).toEqual({ codes: ["nothingLeft.ambos"] });
  });

  it("says each code at its field, and none for another step's", () => {
    expect(belongingError("qty_child_seat")).toEqual([
      "qty_child_seat",
      "Escriba cuántas, de 1 a 9.",
    ]);
    expect(belongingError(OTHER_TEXT)?.[0]).toBe(OTHER_TEXT);
    expect(belongingError(BELONGINGS_NOTE)?.[0]).toBe(BELONGINGS_NOTE);
    expect(belongingError("nothingLeft.ambos")).toEqual([
      NOTHING_LEFT,
      "Hay pertenencias marcadas. Quítelas, o desmarque «No deja nada».",
    ]);
    expect(belongingError("reported")).toBeNull();
    expect(belongingError("toString")).toBeNull();
  });

  it("knows its own fields; the note is a value of its own", () => {
    for (const name of [
      itemField("jack"),
      qtyField("spare_tire"),
      OTHER_TEXT,
      NOTHING_LEFT,
    ])
      expect(isBelongingField(name), name).toBe(true);
    for (const name of [BELONGINGS_NOTE, "reported", "kind_front", "item_"])
      expect(isBelongingField(name), name).toBe(false);
  });

  it("knows which of its fields have a place for a problem: a counted item's count, «Otro»'s words, «No deja nada»", () => {
    for (const name of [
      qtyField("spare_tire"),
      qtyField("child_seat"),
      OTHER_TEXT,
      NOTHING_LEFT,
    ])
      expect(saysBelongingError(name), name).toBe(true);
    for (const name of [itemField("jack"), qtyField("jack"), BELONGINGS_NOTE])
      expect(saysBelongingError(name), name).toBe(false);
  });

  it("as typed, keeps what would pass and leaves out the rest", () => {
    expect(
      typedBelongings({
        ...on("spare_tire", "child_seat", "keys", "other", "jack"),
        [qtyField("spare_tire")]: "44",
        [qtyField("child_seat")]: "3",
        [OTHER_TEXT]: ` ${"x".repeat(BELONGINGS_OTHER_MAX + 20)}`,
        [NOTHING_LEFT]: "1",
      }),
    ).toEqual([
      { item: "spare_tire", qty: 1 },
      { item: "jack" },
      { item: "child_seat", qty: 3 },
      { item: "other", text: "x".repeat(BELONGINGS_OTHER_MAX) },
    ]);
    expect(typedBelongings({ [NOTHING_LEFT]: "1" })).toEqual([]);
    expect(typedBelongings({ [OTHER_TEXT]: "Lentes" })).toBeNull();
  });
});

describe("the belongings as text", () => {
  const items = [
    { item: "spare_tire", qty: 2 },
    { item: "jack" },
    { item: "other", text: "Lentes de sol" },
  ] as const;

  it("go to a step's value and back", () => {
    expect(belongingsText(null)).toBe("");
    expect(belongingsFrom("")).toBeNull();
    expect(belongingsFrom(belongingsText([]))).toEqual([]);
    expect(belongingsFrom(belongingsText([...items]))).toEqual(items);
  });

  it("go to the step's fields and back", () => {
    expect(belongingFields(null)).toEqual({});
    expect(belongingFields([])).toEqual({ [NOTHING_LEFT]: "1" });
    const fields = belongingFields([...items]);
    expect(fields).toEqual({
      item_spare_tire: "1",
      qty_spare_tire: "2",
      item_jack: "1",
      item_other: "1",
      [OTHER_TEXT]: "Lentes de sol",
    });
    expect(belongingsOf(fields)).toEqual({ belongings: items, note: null });
  });

  it("compare whatever the order of their items", () => {
    const text = belongingsText([...items]);
    const turned = belongingsText([...items].reverse());
    expect(turned).not.toBe(text);
    expect(belongingsKey(turned)).toBe(belongingsKey(text));
    expect(belongingsKey(belongingsText([]))).not.toBe(belongingsKey(""));
    expect(belongingsKey("")).toBe("");
  });

  it("read anything else as not recorded", () => {
    for (const text of [
      "x",
      "{}",
      '[{"item":"keys"}]',
      '[{"item":"spare_tire"}]',
      '[{"item":"spare_tire","qty":12}]',
      '[{"item":"other"}]',
      '[{"item":"jack"},{"item":"jack"}]',
      "[7]",
    ])
      expect(belongingsFrom(text), text).toBeNull();
  });

  it("say each item on its line, as a person reads it", () => {
    expect(belongingsShown(null)).toBe("");
    expect(belongingsShown([])).toBe("No deja nada");
    expect(belongingsShown([...items, { item: "child_seat", qty: 1 }])).toBe(
      "Llanta de repuesto (2)\nGata\nLentes de sol\nSilla de bebé",
    );
  });
});

describe("what the database stored", () => {
  it("comes back as the items, or not recorded", () => {
    expect(storedBelongings(null)).toBeNull();
    expect(storedBelongings([])).toEqual([]);
    expect(
      storedBelongings([
        { item: "child_seat", qty: 2 },
        { item: "other", text: "Paraguas" },
      ]),
    ).toEqual([
      { item: "child_seat", qty: 2 },
      { item: "other", text: "Paraguas" },
    ]);
    expect(storedBelongings([{ item: "keys" }])).toBeNull();
    expect(storedBelongings("jack")).toBeNull();
  });
});

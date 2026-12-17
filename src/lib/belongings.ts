// Step 6's belongings (docs/f2.md, R8 and F2-G2): what the customer leaves in the vehicle; the database holds the same list (bootstrap.sql, section 18).

/** The items, in the form's order; a counted one says how many. */
export const BELONGING_ITEMS = [
  { id: "spare_tire", label: "Llanta de repuesto", counted: true },
  { id: "jack", label: "Gata", counted: false },
  { id: "tools", label: "Herramientas", counted: false },
  { id: "radio", label: "Radio o pantalla", counted: false },
  { id: "documents", label: "Documentos", counted: false },
  { id: "child_seat", label: "Silla de bebé", counted: true },
  { id: "valuables", label: "Objetos de valor", counted: false },
  { id: "other", label: "Otro", counted: false },
] as const;
type Item = (typeof BELONGING_ITEMS)[number];
type ItemId = Item["id"];
const OTHER = "other";

export const BELONGINGS_QTY_MAX = 9;
export const BELONGINGS_OTHER_MAX = 200;
export const BELONGINGS_NOTE_MAX = 300;

/** One per item: how many of a counted one, the person's own words on «Otro». */
type Belonging = { item: ItemId; qty?: number; text?: string };
/** Null while not recorded; none is «No deja nada». */
type Belongings = Belonging[] | null;

export const itemField = (id: string) => `item_${id}`;
export const qtyField = (id: string) => `qty_${id}`;
/** What «Otro» is, in the person's own words. */
export const OTHER_TEXT = "otherText";
/** The step's note: a value of its own, with items or without. */
export const BELONGINGS_NOTE = "belongingsNote";
/** «No deja nada», the step's checkbox. */
export const NOTHING_LEFT = "nothingLeft";

/** Whether a form's field is one of the list's (the note is its own value). */
export const isBelongingField = (name: string) =>
  name === OTHER_TEXT ||
  name === NOTHING_LEFT ||
  /^(item|qty)_[a-z_]+$/.test(name);

/** Whether a field of the list has a place on screen for its problem: a counted item's count, «Otro»'s words, «No deja nada». */
export const saysBelongingError = (name: string) =>
  name === OTHER_TEXT ||
  name === NOTHING_LEFT ||
  BELONGING_ITEMS.some((i) => i.counted && qtyField(i.id) === name);

/** The list as the step's fields hold it: what a form starts from, and a conflict's own sends again. */
export const belongingFields = (
  belongings: Belongings,
): Record<string, string> =>
  Object.fromEntries(
    belongings?.length === 0
      ? [[NOTHING_LEFT, "1"]]
      : (belongings ?? []).flatMap((b) => [
          [itemField(b.item), "1"],
          ...(b.qty ? [[qtyField(b.item), String(b.qty)]] : []),
          ...(b.text ? [[OTHER_TEXT, b.text]] : []),
        ]),
  );

type Form = Record<string, string | undefined>;
const trimmed = (v: string | undefined) => (v ?? "").trim();
const length = (v: string) => [...v].length;
const QTY = /^[1-9]$/;

// An item as its fields say it: itself, a code of what does not pass, or nothing while «Otro» says nothing.
function read(form: Form, { id, counted }: Item): Belonging | string | null {
  if (form[itemField(id)] !== "1") return null;
  if (id === OTHER) {
    const text = trimmed(form[OTHER_TEXT]);
    if (!text) return null;
    return length(text) > BELONGINGS_OTHER_MAX
      ? OTHER_TEXT
      : { item: id, text };
  }
  if (!counted) return { item: id };
  // Chosen with its count left empty is one.
  const qty = trimmed(form[qtyField(id)]) || "1";
  return QTY.test(qty) ? { item: id, qty: Number(qty) } : qtyField(id);
}

/** The step's form as the database stores it, or each field's code of what does not pass. */
export function belongingsOf(
  form: Form,
): { belongings: Belonging[]; note: string | null } | { codes: string[] } {
  const items: Belonging[] = [];
  const codes: string[] = [];
  for (const item of BELONGING_ITEMS) {
    const got = read(form, item);
    if (typeof got === "string") codes.push(got);
    else if (got) items.push(got);
  }
  const none = form[NOTHING_LEFT] === "1";
  if (none && (items.length || codes.length))
    return { codes: [`${NOTHING_LEFT}.ambos`] };
  const note = trimmed(form[BELONGINGS_NOTE]).replace(/\r\n/g, "\n");
  if (length(note) > BELONGINGS_NOTE_MAX) codes.push(BELONGINGS_NOTE);
  if (codes.length) return { codes };
  // Required (R8, F2-H3): something left, or «No deja nada»; a note alone is neither.
  if (!items.length && !none)
    return {
      // «Otro» chosen alone holds «No deja nada»: its words are what is missing.
      codes: [
        form[itemField(OTHER)] === "1"
          ? `${OTHER_TEXT}.falta`
          : `${NOTHING_LEFT}.falta`,
      ],
    };
  return { belongings: items, note: note || null };
}

const MESSAGES: Record<string, string> = {
  qty: `Escriba cuántas, de 1 a ${BELONGINGS_QTY_MAX}.`,
  [OTHER_TEXT]: `Lo que deja lleva hasta ${BELONGINGS_OTHER_MAX} letras.`,
  [`${OTHER_TEXT}.falta`]: "Escriba qué más deja, o quite «Otro».",
  [BELONGINGS_NOTE]: `La nota lleva hasta ${BELONGINGS_NOTE_MAX} letras.`,
  [`${NOTHING_LEFT}.ambos`]:
    "Hay pertenencias marcadas. Quítelas, o desmarque «No deja nada».",
  [`${NOTHING_LEFT}.falta`]:
    "Marque al menos una pertenencia, o marque «No deja nada».",
};

/** A code's field and its words, or null when the code is not this step's. */
export function belongingError(
  code: string,
): [field: string, text: string] | null {
  const [field, reason] = code.split(".");
  const key = [field.split("_")[0], reason].filter(Boolean).join(".");
  return Object.hasOwn(MESSAGES, key) ? [field, MESSAGES[key]] : null;
}

/** The step's list as typed: what a conflict keeps and compares; what would not pass is cut to what does. */
export function typedBelongings(form: Form): Belongings {
  const items = BELONGING_ITEMS.map((item) => {
    const cut = {
      ...form,
      [OTHER_TEXT]: [...trimmed(form[OTHER_TEXT])]
        .slice(0, BELONGINGS_OTHER_MAX)
        .join(""),
      ...(!QTY.test(trimmed(form[qtyField(item.id)])) && {
        [qtyField(item.id)]: "1",
      }),
    };
    return read(cut, item);
  }).filter((b): b is Belonging => !!b && typeof b !== "string");
  return items.length ? items : form[NOTHING_LEFT] === "1" ? [] : null;
}

function itemFrom(v: unknown): Belonging | null {
  if (!v || typeof v !== "object") return null;
  const { item, qty, text } = v as Record<string, unknown>;
  const known = BELONGING_ITEMS.find((i) => i.id === item);
  if (!known) return null;
  if (known.id === OTHER)
    return typeof text === "string" && text.trim()
      ? { item: known.id, text: text.trim() }
      : null;
  if (!known.counted) return { item: known.id };
  return typeof qty === "number" && QTY.test(String(qty))
    ? { item: known.id, qty }
    : null;
}

// A list read back whole: one that names anything else, or an item twice, is none.
function listFrom(v: unknown): Belongings {
  if (!Array.isArray(v)) return null;
  const items = v.map(itemFrom);
  return items.every((b) => !!b) &&
    new Set(items.map((b) => b.item)).size === items.length
    ? items
    : null;
}

/** What the database holds, as the step shows it. */
export const storedBelongings = (stored: unknown) => listFrom(stored);

/** A step's value (`StepValues.belongings`): empty while not recorded, else the items as JSON. */
export const belongingsText = (belongings: Belongings) =>
  belongings ? JSON.stringify(belongings) : "";

/** A step's value read back; anything that is none is not recorded. */
export function belongingsFrom(text: string): Belongings {
  if (!text.trim()) return null;
  try {
    return listFrom(JSON.parse(text));
  } catch {
    return null;
  }
}

/** A step's value whatever the order of its items, for comparing two. */
export const belongingsKey = (text: string) => {
  const items = belongingsFrom(text);
  return items
    ? JSON.stringify(
        items
          .map((b) => [b.item, b.qty ?? 0, b.text ?? ""] as const)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      )
    : "";
};

const labelOf = (id: ItemId) =>
  BELONGING_ITEMS.find((i) => i.id === id)?.label ?? id;

/** One item in words: its name, how many when more than one, or the person's own. */
export const belongingShown = (b: Belonging) =>
  b.text ?? `${labelOf(b.item)}${(b.qty ?? 1) > 1 ? ` (${b.qty})` : ""}`;

/** The belongings in words, one a line: the summary, and a conflict's two sides. */
export const belongingsShown = (belongings: Belongings) =>
  !belongings
    ? ""
    : belongings.length === 0
      ? "No deja nada"
      : belongings.map(belongingShown).join("\n");

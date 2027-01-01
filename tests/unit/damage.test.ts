import { describe, expect, it } from "vitest";
import { VEHICLE_TYPES } from "@/lib/customers";
import {
  DAMAGE_KINDS,
  DAMAGE_NOTE_MAX,
  type DamageKind,
  damageError,
  damageFields,
  damagesFrom,
  damagesKey,
  damagesOf,
  damagesShown,
  damagesText,
  type Drawing,
  DRAWINGS,
  drawingOf,
  isDamageField,
  kindField,
  kindLabel,
  kindsLabel,
  kindsOf,
  keptDamages,
  keptFrom,
  loneNotes,
  loneNotesShown,
  type Mark,
  NO_DAMAGE,
  noteField,
  notedOver,
  notesLeft,
  notOffered,
  offered,
  storedDamages,
  typedDamages,
  zoneLabel,
  zoneHint,
} from "@/lib/damage";

// Step 5's marks (docs/f2.md, R8; F2-G, DANOS3): the kinds each part offers, each drawing's zones, and a form read as the database stores it.

describe("the drawings", () => {
  it("give every vehicle type one", () => {
    expect(
      Object.fromEntries(VEHICLE_TYPES.map((t) => [t, drawingOf(t)])),
    ).toEqual({
      automobile: "car",
      suv: "suv",
      pickup: "pickup",
      motorcycle: "motorcycle",
      van: "van",
      light_truck: "truck",
      heavy_truck: "truck",
      tractor_unit: "tractor",
      microbus: "van",
      midibus: "bus",
      bus: "bus",
      moped: "motorcycle",
      quad: "quad",
      special_equipment: "other",
      other: "other",
    });
  });

  it("name each zone once, every one with its own words", () => {
    const labels = new Map<string, string>();
    for (const [drawing, zones] of Object.entries(DRAWINGS)) {
      expect(new Set(zones).size, drawing).toBe(zones.length);
      expect(zones.length, drawing).toBeLessThanOrEqual(40);
      for (const z of zones) {
        expect(z, drawing).toMatch(/^[a-z]+(_[a-z]+)*$/);
        expect(zoneLabel(z), z).not.toBe(z);
        labels.set(z, zoneLabel(z));
      }
    }
    expect(new Set(labels.values()).size).toBe(labels.size);
    expect(zoneLabel("left_front_door")).toBe("Puerta delantera izquierda");
    expect(zoneLabel("right_mirror")).toBe("Espejo derecho");
  });

  // docs/f2.md, F2-G: what a person at the counter names on each one.
  it("have the lights as parts of their own, on every one", () => {
    const pairs = (...parts: string[]) =>
      ["left", "right"].flatMap((s) => parts.map((p) => `${s}_${p}`));
    const own: Record<Drawing, string[]> = {
      car: pairs("headlight", "taillight", "front_window", "rear_window"),
      suv: pairs("headlight", "taillight", "front_window", "rear_window"),
      van: pairs("headlight", "taillight", "front_window", "rear_window"),
      pickup: pairs("headlight", "taillight", "front_window", "rear_window"),
      truck: [
        "rear_bumper",
        ...pairs("headlight", "taillight", "front_window"),
      ],
      tractor: pairs("fuel_tank", "headlight", "taillight", "front_window"),
      bus: [
        "front_door",
        "rear_door",
        ...pairs("headlight", "taillight", "front_window", "rear_window"),
      ],
      motorcycle: ["headlight", "taillight", ...pairs("fairing")],
      quad: [
        "front_rack",
        "rear_rack",
        ...pairs("front_fender", "rear_fender", "headlight", "taillight"),
      ],
      other: ["glass", "lights", ...pairs("front_wheel", "rear_wheel")],
    };
    for (const [drawing, zones] of Object.entries(own))
      expect(DRAWINGS[drawing as Drawing], drawing).toEqual(
        expect.arrayContaining(zones),
      );
    expect(zoneLabel("left_headlight")).toBe("Faro izquierdo");
    expect(zoneLabel("right_taillight")).toBe("Stop derecho");
    expect(zoneLabel("left_front_window")).toBe("Vidrio delantero izquierdo");
    // A motorcycle has one of each, and a bus its doors on one side.
    expect(zoneLabel("headlight")).toBe("Faro");
    expect(zoneLabel("taillight")).toBe("Stop");
    expect(zoneLabel("front_door")).toBe("Puerta delantera");
  });

  // What a reception marked before a drawing's change stays on it: parts are only added (docs/f2.md, F2-G).
  it("keep every part they had before", () => {
    const side = [
      "front_fender",
      "front_door",
      "rear_door",
      "front_wheel",
      "rear_wheel",
      "mirror",
    ];
    const before: [Drawing, string[], string][] = [
      [
        "car",
        ["front", "hood", "windshield", "roof", "rear_glass", "trunk", "rear"],
        "rear_fender",
      ],
      [
        "suv",
        ["front", "hood", "windshield", "roof", "tailgate", "rear"],
        "rear_fender",
      ],
      [
        "van",
        ["front", "windshield", "roof", "tailgate", "rear"],
        "rear_fender",
      ],
      [
        "pickup",
        ["front", "hood", "windshield", "roof", "bed", "tailgate", "rear"],
        "bed_side",
      ],
    ];
    for (const [drawing, whole, last] of before)
      expect(DRAWINGS[drawing], drawing).toEqual(
        expect.arrayContaining([
          ...whole,
          ...["left", "right"].flatMap((s) =>
            [...side, last].map((p) => `${s}_${p}`),
          ),
        ]),
      );
    // The six of DANOS4, as they were unfolded.
    const wheels = ["front_wheel", "rear_wheel"];
    const unfolded: [Drawing, string[], string[]][] = [
      [
        "truck",
        ["front", "windshield", "roof", "cargo", "rear"],
        ["front_door", "cargo_side", "mirror", ...wheels],
      ],
      [
        "tractor",
        ["front", "hood", "windshield", "roof", "chassis", "rear"],
        ["front_fender", "front_door", "chassis_side", "mirror", ...wheels],
      ],
      [
        "bus",
        ["front", "windshield", "roof", "rear_glass", "rear"],
        ["front_side", "middle_side", "rear_side", "mirror", ...wheels],
      ],
      [
        "motorcycle",
        [
          "front",
          "handlebar",
          "tank",
          "seat",
          "rear",
          "front_wheel",
          "rear_wheel",
          "exhaust",
        ],
        ["side", "mirror"],
      ],
      ["quad", ["front", "handlebar", "seat", "rear"], ["side", ...wheels]],
      ["other", ["front", "top", "rear"], ["side"]],
    ];
    for (const [drawing, whole, parts] of unfolded)
      expect(DRAWINGS[drawing], drawing).toEqual(
        expect.arrayContaining([
          ...whole,
          ...["left", "right"].flatMap((s) => parts.map((p) => `${s}_${p}`)),
        ]),
      );
  });
});

describe("what a part holds besides its name", () => {
  it("is said where the name leaves it out", () => {
    expect(zoneHint("car", "trunk")).toBe(
      "La tapa completa, por arriba y por atrás.",
    );
    expect(zoneHint("car", "rear")).toBe(
      "Con el búmper y el panel que lo rodea.",
    );
    expect(zoneHint("pickup", "front")).toBe("Con la parrilla y el búmper.");
    // A van has no hood of its own.
    expect(DRAWINGS.van).not.toContain("hood");
    expect(zoneHint("van", "front")).toContain("tapa del motor");
    expect(zoneHint("suv", "right_rear_window")).toBe(
      zoneHint("van", "left_rear_window"),
    );
    // A car's rear side window is one.
    expect(zoneHint("car", "left_rear_window")).toBeUndefined();
    expect(zoneHint("car", "hood")).toBeUndefined();
  });

  it("says what a small part was joined to", () => {
    // Turn signals, too small for a thumb, go with what holds them.
    for (const [drawing, zone] of [
      ["motorcycle", "front"],
      ["motorcycle", "rear"],
    ] as const)
      expect(zoneHint(drawing, zone), `${drawing} ${zone}`).toContain(
        "direccional",
      );
    expect(zoneHint("truck", "cargo")).toContain("cajón");
    expect(zoneHint("bus", "rear_door")).toContain("si tiene");
    expect(zoneHint("other", "lights")).toContain("trabajo");
    // A quad's nose has no grille to speak of.
    expect(zoneHint("quad", "front")).not.toBe(zoneHint("car", "front"));
  });

  // docs/f2.md, "Parts and damages": each one's hint, a pair's said once.
  it("are these, each on the drawings that need it, and no others", () => {
    const FRONT = "Con la parrilla y el búmper.";
    const REAR = "Con el búmper y el panel que lo rodea.";
    const WINDOWS = "Todos los de ese lado, detrás del delantero.";
    const DOUBLE = "Todas las de atrás, de ese lado.";
    const HINTS: Record<Drawing, Record<string, string>> = {
      car: {
        front: FRONT,
        trunk: "La tapa completa, por arriba y por atrás.",
        rear: REAR,
      },
      suv: { front: FRONT, rear: REAR, rear_window: WINDOWS },
      van: {
        front: "Con la tapa del motor, la parrilla y el búmper.",
        rear: REAR,
        rear_window: WINDOWS,
      },
      pickup: {
        front: FRONT,
        roof: "Con la parte de atrás de la cabina.",
        rear: REAR,
      },
      truck: {
        front: FRONT,
        roof: "El de la cabina.",
        cargo: "El techo y el frente del furgón, o el cajón por dentro.",
        rear: "Las puertas de la carga, o la compuerta del cajón.",
        rear_wheel: DOUBLE,
      },
      tractor: {
        front: FRONT,
        chassis: "Hasta el final, donde van los stops.",
        rear: "La pared de atrás de la cabina.",
        rear_wheel: DOUBLE,
      },
      bus: {
        front: FRONT,
        rear: REAR,
        rear_door: "La del centro o la de atrás, si tiene.",
        rear_window: WINDOWS,
      },
      motorcycle: {
        front: "El guardabarros, la horquilla y las direccionales.",
        rear: "La cola, la placa y las direccionales.",
        side: "El motor y las tapas.",
      },
      quad: {
        front: "La trompa y el búmper.",
        rear: "La cola y el búmper.",
        side: "El motor, las tapas y el estribo.",
      },
      other: {
        front: FRONT,
        glass: "Todos, con el parabrisas.",
        top: "El techo, la tapa y la plataforma.",
        lights: "Las de adelante, las de atrás y las de trabajo.",
        rear: "Con el búmper y la compuerta.",
        side: "Con las puertas y las tapas.",
        front_wheel: "O la oruga, adelante.",
        rear_wheel: "O la oruga, atrás.",
      },
    };
    for (const drawing of Object.keys(DRAWINGS) as Drawing[]) {
      const said = DRAWINGS[drawing].flatMap((zone) => {
        const hint = zoneHint(drawing, zone);
        return hint ? [[zone.replace(/^(left|right)_/, ""), hint]] : [];
      });
      expect(Object.fromEntries(said), drawing).toEqual(HINTS[drawing]);
    }
  });
});

describe("the kinds of damage", () => {
  const said = (drawing: Drawing, zone: string) =>
    kindsOf(drawing, zone).map(kindLabel);
  const BODY = ["Rayón", "Golpe", "Óxido"];
  const BUMPER = ["Rayón", "Golpe", "Quebrado"];
  const GLASS = ["Astillado", "Quebrado"];
  const LIGHT = ["Quebrado", "Opaco"];
  const MIRROR = ["Rayón", "Quebrado", "Suelto", "Falta"];
  const WHEEL = [
    "Desinflada",
    "Estallada",
    "Gastada",
    "Aro rayado",
    "Aro golpeado",
  ];
  const FRAME = ["Golpe", "Óxido", "Quebrado", "Gastada"];
  const BARS = ["Rayón", "Torcido", "Óxido", "Quebrado"];
  const SEAT = ["Rasgado", "Manchado", "Suelto"];
  const EXHAUST = ["Rayón", "Golpe", "Óxido", "Suelto"];
  // docs/f2.md, F2-G: every part, on one row; one a drawing has of another kind, by its drawing.
  const TABLE: Record<string, string[]> = {
    front: BUMPER,
    rear: BUMPER,
    rear_bumper: BUMPER,
    "truck rear": BODY,
    "tractor rear": BODY,
    hood: BODY,
    roof: BODY,
    trunk: BODY,
    tailgate: BODY,
    bed: BODY,
    front_fender: BODY,
    front_door: BODY,
    rear_door: BODY,
    rear_fender: BODY,
    bed_side: BODY,
    windshield: GLASS,
    rear_glass: GLASS,
    front_window: GLASS,
    rear_window: GLASS,
    glass: GLASS,
    headlight: LIGHT,
    taillight: LIGHT,
    lights: LIGHT,
    mirror: MIRROR,
    front_wheel: WHEEL,
    rear_wheel: WHEEL,
    cargo: BODY,
    cargo_side: BODY,
    chassis: FRAME,
    chassis_side: BODY,
    fuel_tank: BODY,
    front_side: BODY,
    middle_side: BODY,
    rear_side: BODY,
    "bus front_door": BUMPER,
    "bus rear_door": BUMPER,
    handlebar: BARS,
    tank: BODY,
    seat: SEAT,
    exhaust: EXHAUST,
    "motorcycle side": BUMPER,
    "motorcycle fairing": MIRROR,
    "quad side": BUMPER,
    "quad front_fender": MIRROR,
    "quad rear_fender": MIRROR,
    front_rack: BARS,
    rear_rack: BARS,
    "other side": BODY,
    "other top": BODY,
  };

  it("are the part's own, on every drawing, and «Otro» on none", () => {
    for (const drawing of Object.keys(DRAWINGS) as Drawing[])
      for (const zone of DRAWINGS[drawing]) {
        const part = zone.replace(/^(left|right)_/, "");
        const row = TABLE[`${drawing} ${part}`] ?? TABLE[part];
        expect(row, `${drawing} ${zone}`).toBeDefined();
        expect(said(drawing, zone), `${drawing} ${zone}`).toEqual(row);
        expect(row).not.toContain("Otro");
      }
  });

  it("keep one a mark already had, though its part no longer offers it, and offer it nowhere else", () => {
    const was = [
      { zone: "roof", kinds: ["other"] as DamageKind[], note: "hundido" },
    ];
    expect(offered("car", "roof", was).map(kindLabel)).toEqual([
      ...BODY,
      "Otro",
    ]);
    expect(offered("car", "hood", was).map(kindLabel)).toEqual(BODY);
    expect(offered("car", "roof", null).map(kindLabel)).toEqual(BODY);
    // As a truck's and a motorcycle's did until DANOS4.
    for (const [drawing, zone, row] of [
      ["truck", "cargo", BODY],
      ["motorcycle", "seat", SEAT],
    ] as const) {
      const old = [{ zone, kinds: ["other"] as DamageKind[] }];
      expect(offered(drawing, zone, old).map(kindLabel)).toEqual([
        ...row,
        "Otro",
      ]);
      expect(offered(drawing, zone, null).map(kindLabel)).toEqual(row);
    }
  });

  it("are said together, as a person says them", () => {
    expect(kindsLabel(["dent"])).toBe("Golpe");
    expect(kindsLabel(["scratch", "dent"])).toBe("Rayón y golpe");
    expect(kindsLabel(["scratch", "dent", "rust"])).toBe(
      "Rayón, golpe y óxido",
    );
    expect(new Set(DAMAGE_KINDS.map((k) => k.label)).size).toBe(
      DAMAGE_KINDS.length,
    );
  });
});

const on = (zone: string, ...kinds: DamageKind[]) =>
  Object.fromEntries(kinds.map((k) => [kindField(zone, k), "1"]));

describe("a step's form", () => {
  const form = (fields: Record<string, string>) =>
    damagesOf(fields, "car", null);

  it("is required (R8): nothing marked, and no «Sin daños visibles», is refused at that choice", () => {
    const missing = { codes: ["noDamage.falta"] };
    expect(form({})).toEqual(missing);
    expect(
      form({
        [kindField("hood", "dent")]: "",
        [noteField("hood")]: "  ",
      }),
    ).toEqual(missing);
    expect(damageError("noDamage.falta")).toEqual([
      NO_DAMAGE,
      "Marque al menos un daño, o marque «Sin daños visibles».",
    ]);
    // A move keeps the step's missing answer as none (F2-I3).
    expect(damagesOf({}, "car", null, true)).toEqual({ damages: null });
  });

  it("is «Sin daños visibles» as an empty list", () => {
    expect(form({ [NO_DAMAGE]: "1" })).toEqual({ damages: [] });
  });

  it("reads each part once, in the drawing's order, with every damage it has and its note trimmed", () => {
    expect(
      form({
        ...on("left_front_door", "dent", "scratch"),
        [noteField("left_front_door")]: "  abajo, cerca de la manija \r\n",
        ...on("hood", "rust"),
        [noteField("hood")]: "",
      }),
    ).toEqual({
      damages: [
        { zone: "hood", kinds: ["rust"] },
        {
          zone: "left_front_door",
          kinds: ["scratch", "dent"],
          note: "abajo, cerca de la manija",
        },
      ],
    });
  });

  it("ignores a zone the drawing lacks", () => {
    expect(form(on("bed", "dent"))).toEqual({ codes: ["noDamage.falta"] });
    expect(damagesOf(on("bed", "dent"), "pickup", null)).toEqual({
      damages: [{ zone: "bed", kinds: ["dent"] }],
    });
  });

  it("refuses, at its part, a damage the part does not have", () => {
    for (const [zone, kind] of [
      ["roof", "flat"],
      ["roof", "other"],
      ["windshield", "dent"],
      ["left_headlight", "rust"],
      ["left_mirror", "dent"],
      ["left_front_wheel", "scratch"],
      ["front", "rust"],
      ["hood", "burnt"],
    ])
      expect(
        form({ [`kind_${zone}-${kind}`]: "1" }),
        `${zone} ${kind}`,
      ).toEqual({ codes: [`kind_${zone}`] });
    // One that passes does not carry one that does not.
    expect(form(on("roof", "dent", "flat"))).toEqual({ codes: ["kind_roof"] });
  });

  it("keeps what a mark of before had, only on its part", () => {
    const was = storedDamages(
      [
        { zone: "roof", kind: "other", note: "hundido" },
        { zone: "left_front_door", kind: "broken" },
      ],
      "car",
    );
    const same = damageFields(was);
    expect(damagesOf(same, "car", was)).toEqual({ damages: was });
    expect(
      damagesOf({ ...same, ...on("roof", "scratch") }, "car", was),
    ).toMatchObject({
      damages: [{ zone: "roof", kinds: ["scratch", "other"] }, {}],
    });
    expect(damagesOf(on("hood", "other"), "car", was)).toEqual({
      codes: ["kind_hood"],
    });
    expect(damagesOf(same, "car", null)).toEqual({
      codes: ["kind_roof", "kind_left_front_door"],
    });
  });

  it("refuses, at its field, a note too long or without its damage, and marks with «Sin daños visibles»", () => {
    expect(
      form({
        ...on("hood", "dent"),
        [noteField("hood")]: "x".repeat(DAMAGE_NOTE_MAX + 1),
        [noteField("roof")]: "hundido",
      }),
    ).toEqual({ codes: ["note_hood", "kind_roof.falta"] });
    expect(
      form({
        ...on("hood", "dent"),
        [noteField("hood")]: "ñ".repeat(DAMAGE_NOTE_MAX),
      }),
    ).toMatchObject({ damages: [{ zone: "hood" }] });
    expect(form({ [NO_DAMAGE]: "1", ...on("hood", "dent") })).toEqual({
      codes: ["noDamage.ambos"],
    });
    // With no mark that passes, the part itself says what is left on it.
    expect(form({ [NO_DAMAGE]: "1", [noteField("roof")]: "hundido" })).toEqual({
      codes: ["kind_roof.falta"],
    });
  });

  it("says each code at its field, and none for another step's", () => {
    expect(damageError("kind_left_front_door.falta")).toEqual([
      "kind_left_front_door",
      "Puerta delantera izquierda: elija qué daño tiene, o borre la nota.",
    ]);
    expect(damageError("note_hood")?.[0]).toBe("note_hood");
    expect(damageError("kind_hood")?.[0]).toBe("kind_hood");
    expect(damageError("noDamage.ambos")?.[0]).toBe("noDamage");
    for (const other of ["odometer", "fuel", "noDamage", "note_hood.falta"])
      expect(damageError(other), other).toBeNull();
  });

  it("as typed, on any drawing, keeps what would pass and leaves out the rest", () => {
    expect(typedDamages({})).toBeNull();
    expect(typedDamages({ [NO_DAMAGE]: "1" })).toEqual([]);
    expect(
      typedDamages({
        ...on("bed", "dent", "scratch"),
        [noteField("bed")]: " y ".padEnd(DAMAGE_NOTE_MAX + 9, "x"),
        "kind_hood-burnt": "1",
        [noteField("roof")]: "sin tipo",
        [NO_DAMAGE]: "1",
        "kind_<b>-dent": "1",
      }),
    ).toEqual([
      {
        zone: "bed",
        kinds: ["scratch", "dent"],
        note: "y ".padEnd(DAMAGE_NOTE_MAX, "x"),
      },
    ]);
    const letters = [..."abcdefgh"];
    const many = Object.fromEntries(
      letters.flatMap((x) => letters.map((y) => [`kind_${x}${y}-dent`, "1"])),
    );
    expect(typedDamages(many)).toHaveLength(40);
  });
});

describe("the marks as text", () => {
  const marks = [
    { zone: "hood", kinds: ["scratch", "rust"] as DamageKind[] },
    {
      zone: "left_front_door",
      kinds: ["dent"] as DamageKind[],
      note: "abajo",
    },
  ];

  it("go to a step's value and back", () => {
    expect(damagesText(null)).toBe("");
    expect(damagesText([])).toBe("[]");
    expect(damagesFrom(damagesText(marks))).toEqual(marks);
    expect(damagesFrom("")).toBeNull();
    expect(damagesFrom("[]")).toEqual([]);
  });

  it("go to the step's fields and back", () => {
    expect(damageFields(null)).toEqual({});
    expect(damageFields([])).toEqual({ [NO_DAMAGE]: "1" });
    expect(damageFields(marks)).toEqual({
      "kind_hood-scratch": "1",
      "kind_hood-rust": "1",
      note_hood: "",
      "kind_left_front_door-dent": "1",
      note_left_front_door: "abajo",
    });
    for (const d of [null, [], marks])
      expect(typedDamages(damageFields(d))).toEqual(d);
    expect(Object.keys(damageFields(marks)).every(isDamageField)).toBe(true);
    expect(isDamageField(NO_DAMAGE)).toBe(true);
    expect(isDamageField("reported")).toBe(false);
  });

  it("compare whatever the order of their marks and kinds, and the shape they were stored in", () => {
    const back = damagesText([
      marks[1],
      { zone: "hood", kinds: ["rust", "scratch"] },
    ]);
    expect(damagesKey(back)).toBe(damagesKey(damagesText(marks)));
    expect(damagesKey("")).toBe("");
    expect(damagesKey("[]")).not.toBe(damagesKey(""));
    expect(damagesKey(damagesText([marks[0]]))).not.toBe(damagesKey(back));
    expect(damagesKey('[{"zone":"hood","kind":"dent"}]')).toBe(
      damagesKey('[{"zone":"hood","kinds":["dent"]}]'),
    );
  });

  it("read anything else as not recorded", () => {
    for (const bad of [
      "{",
      '"x"',
      '[{"zone":1}]',
      '[{"zone":"hood"}]',
      '[{"zone":"hood","kinds":[]}]',
      '[{"zone":"hood","kinds":["burnt"]}]',
      '[{"zone":"hood","kinds":"dent"}]',
    ])
      expect(damagesFrom(bad), bad).toBeNull();
  });

  it("say each part on its line, as a person reads it", () => {
    expect(damagesShown(null)).toBe("");
    expect(damagesShown([])).toBe("Sin daños visibles");
    expect(damagesShown(marks)).toBe(
      "Capó: rayón y óxido\nPuerta delantera izquierda: golpe (abajo)",
    );
  });

  // The conflict's copy without scripts holds 12 000 (reception_conflicts_typed): whole, or not at all.
  it("fit a conflict's copy with every part marked with all it can have, and a full note", () => {
    for (const [drawing, zones] of Object.entries(DRAWINGS))
      expect(
        damagesText(
          zones.map((zone) => ({
            zone,
            kinds: [...kindsOf(drawing as Drawing, zone)],
            note: "x".repeat(DAMAGE_NOTE_MAX),
          })),
        ).length,
        drawing,
      ).toBeLessThan(10_000);
  });
});

describe("what the database stored", () => {
  it("comes back in the drawing's order, without what the drawing lacks", () => {
    const stored = [
      { zone: "left_front_door", kinds: ["dent", "scratch"], note: "abajo" },
      { zone: "bed", kinds: ["dent"] },
      { zone: "hood", kinds: ["scratch"] },
    ];
    expect(storedDamages(stored, "car")).toEqual([
      { zone: "hood", kinds: ["scratch"] },
      { zone: "left_front_door", kinds: ["scratch", "dent"], note: "abajo" },
    ]);
    expect(storedDamages([], "car")).toEqual([]);
    expect(storedDamages(null, "car")).toBeNull();
    // Marks none of which is on the drawing are not «Sin daños visibles»: nothing is recorded for it.
    expect(
      storedDamages([{ zone: "trunk", kinds: ["dent"] }], "pickup"),
    ).toBeNull();
  });

  it("reads a mark of before DANOS3, one kind each, in its own words", () => {
    const marks = storedDamages(
      [
        { zone: "front", kind: "broken" },
        { zone: "roof", kind: "other", note: "hundido" },
        { zone: "left_front_wheel", kind: "dent" },
      ],
      "car",
    );
    expect(damagesShown(marks)).toBe(
      "Frente: quebrado\nTecho: otro (hundido)\nLlanta delantera izquierda: golpe",
    );
  });
});

describe("what a form holds beside its marks", () => {
  it("is the notes of parts with no damage chosen", () => {
    expect(
      loneNotes({
        "kind_hood-dent": "1",
        note_hood: "Junto a la insignia",
        note_trunk: " Junto al logo ",
        note_roof: "  ",
        note_front: "",
        [NO_DAMAGE]: "1",
      }),
    ).toEqual({ note_trunk: " Junto al logo " });
  });

  // docs/forms.md, "Nothing typed is dropped": a note typed alone never takes another's place in silence.
  it("is compared as their marks with the note over them, when it would take another's note's place", () => {
    const theirs: Mark[] = [
      { zone: "hood", kinds: ["dent"], note: "Lo de Ana" },
      { zone: "roof", kinds: ["scratch"] },
    ];
    expect(
      notedOver(theirs, { note_hood: " Lo mío ", note_trunk: "x" }),
    ).toEqual([
      { zone: "hood", kinds: ["dent"], note: "Lo mío" },
      { zone: "roof", kinds: ["scratch"] },
    ]);
    expect(notedOver(theirs, { note_roof: "Lo mío" })?.[1]).toEqual({
      zone: "roof",
      kinds: ["scratch"],
      note: "Lo mío",
    });
    // The same words, or a part they did not mark: nothing to choose there.
    expect(notedOver(theirs, { note_hood: "Lo de Ana " })).toBeNull();
    expect(notedOver(theirs, { note_trunk: "Lo mío" })).toBeNull();
    expect(notedOver(null, { note_hood: "Lo mío" })).toBeNull();
  });

  it("stays on the parts someone else's marks leave alone", () => {
    const theirs: Mark[] = [
      { zone: "hood", kinds: ["dent"], note: "Lo de Ana" },
    ];
    const form = { note_hood: "Lo mío", note_trunk: "Junto al logo" };
    expect(notesLeft(theirs, form)).toEqual({ note_trunk: "Junto al logo" });
    expect(notesLeft([], form)).toEqual(form);
    expect(notesLeft(theirs, { note_hood: "Lo mío" })).toBeNull();
  });

  it("is the damages of before that no part offers over the marks saved now", () => {
    const form = {
      "kind_hood-dent": "1",
      "kind_windshield-other": "1",
      "kind_windshield-broken": "1",
      // A part of another drawing is said by the step's own notice.
      "kind_bed-other": "1",
    };
    expect(notOffered("car", [], form)).toEqual([
      { zone: "windshield", name: "kind_windshield-other" },
    ]);
    expect(
      notOffered("car", [{ zone: "windshield", kinds: ["other"] }], form),
    ).toEqual([]);
  });
});

// A save without scripts that met another's: what was typed waits as one text (docs/forms.md, "Someone else's save").
describe("the copy a conflict keeps", () => {
  const roof = { "kind_roof-scratch": "1", note_roof: "largo" };
  const marks = '[{"zone":"roof","kinds":["scratch"],"note":"largo"}]';

  it("with no lone note, is the marks as the step's value", () => {
    expect(keptDamages(roof)).toBe(marks);
    expect(keptFrom(marks)).toEqual({ damages: marks });
    expect(keptFrom(keptDamages({ noDamage: "1" }))).toEqual({ damages: "[]" });
    expect(keptFrom(keptDamages({}))).toEqual({ damages: "" });
  });

  it("holds the lone notes beside the marks, each no longer than a note may be", () => {
    const sent = { ...roof, note_hood: ` ${"ñ".repeat(DAMAGE_NOTE_MAX + 9)}` };
    expect(keptFrom(keptDamages(sent))).toEqual({
      damages: marks,
      notes: { note_hood: "ñ".repeat(DAMAGE_NOTE_MAX) },
    });
    expect(keptFrom(keptDamages({ note_hood: "golpecito" }))).toEqual({
      damages: "",
      notes: { note_hood: "golpecito" },
    });
  });

  it("fits its column whole, with every part of the largest drawing marked or noted", () => {
    const most = Math.max(...Object.values(DRAWINGS).map((d) => d.length));
    const notes = Object.fromEntries(
      Object.values(DRAWINGS)
        .find((d) => d.length === most)!
        .map((z) => [noteField(z), "ñ".repeat(DAMAGE_NOTE_MAX)]),
    );
    expect(keptDamages(notes).length).toBeLessThanOrEqual(12_000);
  });

  it("read back, lets through only notes", () => {
    const text = JSON.stringify({
      marks: [],
      notes: { note_hood: "sí", revision: "9", note_roof: 4 },
    });
    expect(keptFrom(text)).toEqual({
      damages: "[]",
      notes: { note_hood: "sí" },
    });
    expect(keptFrom("{no es JSON")).toEqual({ damages: "" });
  });

  it("says each lone note by its part, a line each", () => {
    expect(
      loneNotesShown({ note_roof: "Cerca de la antena", note_hood: "x" }),
    ).toBe(
      "Techo: nota sin daño elegido (Cerca de la antena)\nCapó: nota sin daño elegido (x)",
    );
  });
});

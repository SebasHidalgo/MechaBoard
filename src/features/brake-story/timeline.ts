import explode from "../../../tools/blender/brake/explode.json";

export type Vec3 = [number, number, number];

export type ExplodePart = {
  direction: Vec3;
  distance: number;
  order: number;
  centre: Vec3;
  hidden?: boolean;
};

export const explodeParts = explode.parts as unknown as Record<
  string,
  ExplodePart
>;

// Offset from rest (model units) and local Euler rotation (radians, XYZ).
// `via` bends the segment that arrives at this key into a curve.
export type PartKey = { p: number; pos?: Vec3; rot?: Vec3; via?: Vec3 };

type PartTrack = {
  keys: PartKey[];
  // Progress ranges where the part is shown; omitted means always.
  visible?: [number, number][];
};

type GroupTrack = {
  id: string;
  parts: string[];
  pivot: Vec3;
  keys: PartKey[];
};

export type CameraKey = {
  p: number;
  position: Vec3;
  target: Vec3;
  fov: number;
};
export type ScalarKey = { p: number; v: number };

export type Chapter = {
  id: string;
  title: string;
  start: number;
  end: number;
  // Part to highlight; the first name present in the model wins.
  highlight?: string[];
};

export type Timeline = {
  chapters: Chapter[];
  parts: Record<string, PartTrack>;
  groups: GroupTrack[];
  model: PartKey[];
  camera: CameraKey[];
  glow: ScalarKey[];
  light: ScalarKey[];
  // 0 assembled, 1 fully apart; exposed as --story-open.
  open: ScalarKey[];
};

export const easeInOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export const span = (p: number, a: number, b: number) =>
  b <= a ? (p >= b ? 1 : 0) : clamp01((p - a) / (b - a));

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const Z: Vec3 = [0, 0, 0];

function dir(name: string, k = 1): Vec3 {
  const e = explodeParts[name];
  return e ? scale(e.direction, e.distance * k) : Z;
}

// ---- default story -----------------------------------------------------

export const CHAPTERS: Chapter[] = [
  { id: "llega", title: "Llega el carro", start: 0, end: 0.15 },
  {
    id: "diagnostico",
    title: "Diagnóstico",
    start: 0.15,
    end: 0.33,
    highlight: ["pad_outer_worn", "pad_outer"],
  },
  { id: "cotizacion", title: "Cotización", start: 0.33, end: 0.52 },
  {
    id: "reparacion",
    title: "Reparación",
    start: 0.52,
    end: 0.7,
    highlight: ["pad_outer"],
  },
  { id: "entrega", title: "Entrega", start: 0.7, end: 0.86 },
  { id: "vuelve", title: "Vuelve", start: 0.86, end: 1 },
];

const POSTER_CAMERA: CameraKey = {
  p: 0,
  position: [-0.58, 0.3, 0.7],
  target: [0, 0.03, 0],
  fov: 32.4,
};

const CALIPER = [
  "caliper_body",
  "piston_1",
  "piston_2",
  "slide_pin_1",
  "slide_pin_2",
  "brake_hose",
  // The hose fitting stays on the hose, so its end never floats free.
  "brake_hose_tab",
];
// The caliper swings up on its right slide pin, like a pad change.
const PIVOT: Vec3 = [0.065, 0.091, -0.051];

// Disassembly window for an explode order (1 moves first).
const BRACKET = ["caliper_bracket", "pad_clip_1", "pad_clip_2"];

function outAt(order: number): [number, number] {
  const a = 0.335 + (order - 1) * 0.022;
  return [a, a + 0.075];
}
// Reassembly runs in reverse order.
function inAt(order: number): [number, number] {
  const a = 0.7 + (6 - order) * 0.017;
  return [a, a + 0.06];
}

function explodeTrack(
  name: string,
  opts: { rot?: Vec3; extra?: Vec3; via?: Vec3; k?: number } = {},
): PartTrack {
  const e = explodeParts[name];
  const order = e?.order ?? 3;
  const [a, b] = outAt(order);
  const [c, d] = inAt(order);
  const out = add(dir(name, opts.k ?? 1), opts.extra ?? Z);
  const rot = opts.rot ?? Z;
  return {
    keys: [
      { p: a },
      { p: b, pos: out, rot, via: opts.via },
      { p: c, pos: out, rot },
      { p: d, via: opts.via ? scale(opts.via, 0.6) : undefined },
    ],
  };
}

function buildDefault(): Timeline {
  const parts: Record<string, PartTrack> = {};

  // Hub side: the hat leaves the hub, the rotor slides off, shield and hub part.
  parts.rotor = explodeTrack("rotor", { extra: [0, -0.01, 0.02] });
  parts.rotor_hat = explodeTrack("rotor_hat", {
    extra: [0, 0.015, 0.05],
    rot: [0.12, -0.18, 0],
  });
  parts.dust_shield = explodeTrack("dust_shield", { rot: [0, 0.12, 0] });
  parts.hub = explodeTrack("hub", {
    extra: [0, -0.02, -0.03],
    rot: [0, 0.2, 0],
  });
  parts.pad_inner = explodeTrack("pad_inner", {
    rot: [-0.32, 0, 0],
    extra: [0, 0.03, -0.02],
    via: [0, 0.03, 0],
  });

  // Pistons slide out of their bores (+Z) inside the moving caliper.
  for (const piston of ["piston_1", "piston_2"]) {
    const [a, b] = outAt(1);
    const [c, d] = inAt(1);
    parts[piston] = {
      keys: [
        { p: a + 0.02 },
        { p: b + 0.02, pos: [0, 0, 0.075] },
        { p: c - 0.01, pos: [0, 0, 0.075] },
        { p: d - 0.02 },
      ],
    };
  }
  // Slide pins come out inboard.
  for (const pin of ["slide_pin_1", "slide_pin_2"]) {
    const [a, b] = outAt(1);
    const [c, d] = inAt(1);
    parts[pin] = {
      keys: [
        { p: a },
        { p: b, pos: [0, 0, -0.08] },
        { p: c, pos: [0, 0, -0.08] },
        { p: d },
      ],
    };
  }

  // The worn pad slides out at diagnosis, floats in the quote, then leaves.
  const worn = explodeParts.pad_outer_worn ? "pad_outer_worn" : "pad_outer";
  const padOut = add(dir("pad_outer"), [0, 0.035, 0.03]);
  const diag: Vec3 = [0, 0.085, 0.12];
  // The worn pad rests 4.75 mm nearer the rotor; land it on the new pad's spot.
  const wear: Vec3 = worn === "pad_outer" ? Z : [0, 0, 0.00475];
  const away: Vec3 = [0.55, 0.55, 0.25];
  const arrive: Vec3 = [-0.6, 0.5, 0.3];
  parts[worn] = {
    keys: [
      { p: 0.2 },
      {
        p: 0.27,
        pos: add(diag, wear),
        rot: [0.35, 0, 0.08],
        via: [0, 0.05, 0.0],
      },
      { p: 0.31, pos: add(diag, wear), rot: [0.35, 0, 0.08] },
      { p: 0.4, pos: add(padOut, wear), rot: [0.3, 0, 0] },
      { p: 0.53, pos: add(padOut, wear), rot: [0.3, 0, 0] },
      { p: 0.58, pos: away, rot: [0.9, 0.6, 0.4], via: [0.1, 0.35, 0.1] },
    ],
    visible: [[0, 0.575]],
  };
  if (worn !== "pad_outer") {
    const [c, d] = inAt(2);
    parts.pad_outer = {
      keys: [
        { p: 0.56, pos: arrive, rot: [-0.8, -0.5, 0.3] },
        { p: 0.63, pos: padOut, rot: [0.3, 0, 0], via: [-0.15, 0.3, 0.1] },
        { p: c, pos: padOut, rot: [0.3, 0, 0] },
        { p: d, via: [0, 0.02, 0] },
      ],
      visible: [[0.565, 1]],
    };
  } else {
    // Without a worn copy, the same pad returns from its exploded spot.
    const [c, d] = inAt(2);
    parts.pad_outer.keys.push(
      { p: 0.63, pos: padOut, rot: [0.3, 0, 0] },
      { p: c, pos: padOut, rot: [0.3, 0, 0] },
      { p: d },
    );
    parts.pad_outer.visible = undefined;
  }

  // Rotor spin-up during the repair; the hat turns with it.
  const spin = Math.PI * 6;
  for (const name of ["rotor", "rotor_hat"]) {
    const t = parts[name];
    const rest = t.keys[1];
    t.keys = [
      t.keys[0],
      rest,
      { p: 0.585, pos: rest.pos, rot: rest.rot },
      { p: 0.685, pos: rest.pos, rot: add(rest.rot ?? Z, [0, 0, spin]) },
      { ...t.keys[2], rot: add(t.keys[2].rot ?? Z, [0, 0, spin]) },
      { ...t.keys[3], rot: [0, 0, spin] },
    ];
  }

  const [ca, cb] = outAt(1);
  const [cc, cd] = inAt(1);
  const [ba, bb] = outAt(3);
  const [bc, bd] = inAt(3);
  const groups: GroupTrack[] = [
    // Clips ride on the bracket they are bolted to.
    {
      id: "bracket",
      parts: BRACKET,
      pivot: explodeParts.caliper_bracket?.centre ?? Z,
      keys: [
        { p: ba },
        {
          p: bb,
          pos: dir("caliper_bracket"),
          rot: [-0.22, 0, 0],
          via: [0, 0.05, 0],
        },
        { p: bc, pos: dir("caliper_bracket"), rot: [-0.22, 0, 0] },
        { p: bd, via: [0, 0.03, 0] },
      ],
    },
    {
      id: "caliper",
      parts: CALIPER,
      pivot: PIVOT,
      keys: [
        { p: 0.165 },
        { p: 0.245, pos: [0, 0.03, 0], rot: [0, 0, -0.46], via: [0, 0.04, 0] },
        { p: ca, pos: [0, 0.03, 0], rot: [0, 0, -0.46] },
        {
          p: cb,
          pos: add(dir("caliper_body"), [0.02, 0.02, 0]),
          rot: [-0.18, 0.1, -0.2],
        },
        {
          p: cc,
          pos: add(dir("caliper_body"), [0.02, 0.02, 0]),
          rot: [-0.18, 0.1, -0.2],
        },
        { p: cd + 0.01, via: [0, 0.06, 0] },
      ],
    },
  ];

  const wide: Vec3 = [-1.12, 0.5, 0.52];
  const camera: CameraKey[] = [
    { ...POSTER_CAMERA, p: 0 },
    // Wheel side: looking at the outboard face.
    { p: 0.11, position: [-0.22, 0.14, 0.86], target: [0, 0.03, 0], fov: 32 },
    // Close on the pads.
    {
      p: 0.25,
      position: [-0.36, 0.36, 0.62],
      target: [0, 0.19, 0.11],
      fov: 30,
    },
    { p: 0.31, position: [-0.32, 0.36, 0.6], target: [0, 0.2, 0.12], fov: 30 },
    // Everything apart.
    { p: 0.45, position: wide, target: [0, 0.09, 0.02], fov: 34 },
    {
      p: 0.53,
      position: [-1.05, 0.46, 0.64],
      target: [0, 0.09, 0.02],
      fov: 34,
    },
    // The rotor spins and glows.
    {
      p: 0.62,
      position: [-0.62, 0.24, 0.62],
      target: [0, 0.03, 0.05],
      fov: 32,
    },
    { p: 0.69, position: [-0.58, 0.22, 0.6], target: [0, 0.03, 0.05], fov: 32 },
    // Back together.
    { p: 0.84, position: [-0.6, 0.3, 0.72], target: [0, 0.03, 0], fov: 32.4 },
    // Slow orbit.
    { p: 1, position: [0.62, 0.34, 0.66], target: [0, 0.03, 0], fov: 32.4 },
  ];

  return {
    chapters: CHAPTERS,
    parts,
    groups,
    // p = 0 matches the poster so the swap from image to 3D does not jump.
    model: [{ p: 0 }],
    camera,
    glow: [
      { p: 0, v: 0 },
      { p: 0.6, v: 0 },
      { p: 0.645, v: 1 },
      { p: 0.66, v: 1 },
      { p: 0.71, v: 0 },
    ],
    open: [
      { p: 0, v: 0 },
      { p: 0.335, v: 0 },
      { p: 0.52, v: 1 },
      { p: 0.7, v: 1 },
      { p: 0.84, v: 0 },
    ],
    light: [
      { p: 0, v: 1 },
      { p: 0.6, v: 1 },
      { p: 0.645, v: 0.72 },
      { p: 0.7, v: 1 },
    ],
  };
}

export const defaultTimeline: Timeline = buildDefault();

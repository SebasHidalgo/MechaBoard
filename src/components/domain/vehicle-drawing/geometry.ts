import type { Drawing } from "@/lib/damage";

// Step 5's drawings (docs/f2.md, R8): each vehicle unfolded, in units of one CSS pixel at 328 px wide.

/** One shape of a zone: `at` holds its mark, `hit` widens a small part, `clip` cuts it to an outline. */
export type ZoneShape = {
  zone: string;
  d: string;
  at: [number, number];
  hit?: string;
  clip?: number;
};
/** A drawing: its outlines (`clips`), zones, and the details over them: `tint` filled, `lines` stroked. */
type Geometry = {
  width: number;
  height: number;
  clips: string[];
  zones: ZoneShape[];
  tint: string[];
  lines: string[];
  labels: { text: string; at: [number, number] }[];
};

type Point = readonly [number, number];
/** Where a view sits in the drawing: its own coordinates to the drawing's. */
type Frame = (x: number, y: number) => [number, number];
type Node = { arc: boolean; v: number[] };

const WIDTH = 328;
const MID = WIDTH / 2;
const n = (v: number) => String(Math.round(v * 10) / 10);
const xy = ([x, y]: Point) => `${n(x)} ${n(y)}`;
const PAIR = /(-?[\d.]+) (-?[\d.]+)/g;

const rad = (deg: number) => (deg * Math.PI) / 180;
const onArc = ([cx, cy, r]: number[], deg: number): Point => [
  cx + r * Math.cos(rad(deg)),
  cy + r * Math.sin(rad(deg)),
];

// An arc as cubic curves, a quarter turn at most each: a mirrored view needs no sweep flag.
function curve(v: number[]) {
  const [cx, cy, r, from, to] = v;
  const steps = Math.ceil(Math.abs(to - from) / 90);
  const step = rad((to - from) / steps);
  const k = (4 / 3) * Math.tan(step / 4) * r;
  let d = "";
  for (let i = 0; i < steps; i++) {
    const a = rad(from) + i * step;
    const b = a + step;
    const p: Point = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const q: Point = [cx + r * Math.cos(b), cy + r * Math.sin(b)];
    const c1: Point = [p[0] - k * Math.sin(a), p[1] + k * Math.cos(a)];
    const c2: Point = [q[0] + k * Math.sin(b), q[1] - k * Math.cos(b)];
    d += ` C ${xy(c1)} ${xy(c2)} ${xy(q)}`;
  }
  return d;
}

// «x,y» a corner, «x,y,r» a rounded one, «@cx,cy,r,from,to» an arc in degrees.
const parse = (spec: string): Node[] =>
  spec
    .trim()
    .split(/\s+/)
    .map((t) => ({
      arc: t.startsWith("@"),
      v: t.replace("@", "").split(",").map(Number),
    }));

function draw(nodes: Node[], closed: boolean) {
  const ends = nodes.map(({ arc, v }): [Point, Point] =>
    arc
      ? [onArc(v, v[3]), onArc(v, v[4])]
      : [
          [v[0], v[1]],
          [v[0], v[1]],
        ],
  );
  const d = nodes.map(({ arc, v }, i) => {
    const cmd = i ? "L" : "M";
    if (arc) return `${cmd} ${xy(ends[i][0])}${curve(v)}`;
    const [x, y, r = 0] = v;
    const end = !closed && (i === 0 || i === nodes.length - 1);
    if (!r || end) return `${cmd} ${xy([x, y])}`;
    const toward = ([qx, qy]: Point): Point => {
      const far = Math.hypot(qx - x, qy - y);
      const t = Math.min(r, far / 2) / far;
      return [x + (qx - x) * t, y + (qy - y) * t];
    };
    const from = toward(ends[(i + nodes.length - 1) % nodes.length][1]);
    const to = toward(ends[(i + 1) % nodes.length][0]);
    return `${cmd} ${xy(from)} Q ${xy([x, y])} ${xy(to)}`;
  });
  return d.join(" ") + (closed ? " Z" : "");
}

const closed = (spec: string) => draw(parse(spec), true);
const open = (spec: string) => draw(parse(spec), false);
/** A closed outline from its right half, listed from the top of the axis to its foot. */
function mirrored(spec: string) {
  const half = parse(spec);
  const other = half
    .filter(({ v }) => v[0] !== 0)
    .reverse()
    .map(({ arc, v }) => ({ arc, v: [-v[0], ...v.slice(1)] }));
  return draw([...half, ...other], true);
}
const box = (x0: number, y0: number, x1: number, y1: number, r = 0) =>
  closed(`${x0},${y0},${r} ${x1},${y0},${r} ${x1},${y1},${r} ${x0},${y1},${r}`);
const ring = (cx: number, cy: number, r: number) =>
  closed(`@${cx},${cy},${r},0,360`);
const flipX = (d: string) => d.replace(PAIR, (_, x, y) => `${n(-x)} ${y}`);
/** A detail and its mirror image. */
const two = (d: string) => [d, flipX(d)];

type Cut = readonly [s: number, bow: number];
// The top view between two cuts across it; a cut bows forward at the centre by `bow`.
const slab = (half: number, [s0, b0]: Cut, [s1, b1]: Cut) =>
  `M ${-half} ${s0 + b0} Q 0 ${s0 - b0} ${half} ${s0 + b0} L ${half} ${s1 + b1} Q 0 ${s1 - b1} ${-half} ${s1 + b1} Z`;

function sketch(height: number, labels: Geometry["labels"]) {
  const g: Geometry = {
    width: WIDTH,
    height,
    clips: [],
    zones: [],
    tint: [],
    lines: [],
    labels,
  };
  const put = (f: Frame, d: string) =>
    d.replace(PAIR, (_, x, y) => xy(f(Number(x), Number(y))));
  return {
    g,
    clip: (f: Frame, d: string) => g.clips.push(put(f, d)) - 1,
    zone(
      zone: string,
      f: Frame,
      d: string,
      at: Point,
      o: { clip?: number; hit?: string } = {},
    ) {
      const [x, y] = f(at[0], at[1]);
      g.zones.push({
        zone,
        d: put(f, d),
        at: [Math.round(x), Math.round(y)],
        ...(o.clip === undefined ? {} : { clip: o.clip }),
        ...(o.hit ? { hit: put(f, o.hit) } : {}),
      });
    },
    tint: (f: Frame, ...ds: string[]) =>
      void g.tint.push(...ds.map((d) => put(f, d))),
    line: (f: Frame, ...ds: string[]) =>
      void g.lines.push(...ds.map((d) => put(f, d))),
  };
}
type Sketch = ReturnType<typeof sketch>;

// The views: side ones in (along, up), the top in (across, along), the faces in (across, up).
function unfold(
  side: number,
  length: number,
  o: { margin?: number; faces?: boolean } = {},
) {
  const { margin = 10, faces = true } = o;
  const gap = 12;
  const top = faces ? 20 + side + gap : 34;
  const rear = top + length + gap;
  const height = faces ? rear + side + 28 : top + length + 34;
  const row = faces ? top - 9 : 14;
  const k = sketch(height, [
    { text: "Frente", at: [MID, 14] },
    { text: "Atrás", at: [MID, height - 6] },
    { text: "Izquierda", at: [margin + side / 2, row] },
    { text: "Derecha", at: [WIDTH - margin - side / 2, row] },
  ]);
  const L: Frame = (s, h) => [margin + h, top + s];
  const R: Frame = (s, h) => [WIDTH - margin - h, top + s];
  const T: Frame = (w, s) => [MID + w, top + s];
  const F: Frame = (w, h) => [MID + w, 20 + h];
  const B: Frame = (w, h) => [MID + w, rear + side - h];
  return { k, L, R, T, F, B };
}
type Views = ReturnType<typeof unfold>;
type Side = "left" | "right";

const flip =
  (f: Frame): Frame =>
  (x, y) =>
    f(-x, y);
/** Once per side: its side view, and the top and the faces mirrored for the left one. */
function both(
  v: Views,
  fn: (side: Side, S: Frame, T: Frame, F: Frame, B: Frame) => void,
) {
  fn("left", v.L, flip(v.T), flip(v.F), flip(v.B));
  fn("right", v.R, v.T, v.F, v.B);
}

/** The top view's zones, front to back, each ending at its cut. */
function bands(
  k: Sketch,
  T: Frame,
  clip: number,
  half: number,
  list: [zone: string, s: number, bow: number, hit?: string][],
) {
  let from: Cut = [0, 0];
  for (const [zone, s, bow, hit] of list) {
    const at: Point = [0, (from[0] + s) / 2];
    k.zone(zone, T, slab(half, from, [s, bow]), at, { clip, hit });
    from = [s, bow];
  }
}

/** A side view's zones, cut from its outline. */
function cuts(
  k: Sketch,
  S: Frame,
  clip: number,
  side: Side,
  list: [part: string, spec: string, at: Point, hit?: string][],
) {
  for (const [part, spec, at, hit] of list)
    k.zone(`${side}_${part}`, S, closed(spec), at, { clip, hit });
}

/** A thumb's room round a side view's mark, where the part itself is thinner than that. */
const around = ([s, h]: Point) => box(s - 14, h - 13, s + 14, h + 13.5);

// A wheel from the side, its rim and hub; a small one takes taps from the ground under it too.
function wheel(
  k: Sketch,
  S: Frame,
  zone: string,
  s: number,
  r: number,
  hit = r < 23.5 ? box(s - 23.5, -10, s + 23.5, 36) : "",
  at = r,
) {
  k.zone(zone, S, ring(s, r, r), [s, at], { hit });
  k.line(S, ring(s, r, r * 0.62), ring(s, r, r * 0.2));
}

/** A view that is one zone: its outline. */
function whole(
  k: Sketch,
  f: Frame,
  zone: string,
  outline: string,
  at: Point,
  hit?: string,
) {
  k.zone(zone, f, outline, at, { clip: k.clip(f, outline), hit });
}

/** A rear face in two: the gate, listed against the outline's turn, over the bumper and the lights. */
function gate(
  k: Sketch,
  B: Frame,
  half: number,
  outline: string,
  door: string,
  low: number,
  at: Point,
) {
  const clip = k.clip(B, outline);
  k.zone("rear", B, `${outline} ${closed(door)}`, [0, low - 14], {
    clip,
    hit: box(-half, low - 46, half, low),
  });
  k.zone("tailgate", B, closed(door), at, { clip });
}

function car(): Geometry {
  const v = unfold(80, 270);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored(
      "0,0,40 30,2,16 46,13,14 50,48,20 49,135,60 50,212,20 47,256,12 34,268,14 0,270,40",
    ),
  );
  bands(k, T, top, 50, [
    ["hood", 66, 6.5],
    ["windshield", 114.5, 3],
    ["roof", 177, -3],
    ["rear_glass", 225, -5],
    ["trunk", 270, 0],
  ]);
  k.tint(
    T,
    "M -42 73 Q 0 62 42 73 L 36.5 113 Q 0 109 -36.5 113 Z",
    "M -36 180 Q 0 184 36 180 L 41 219 Q 0 228 -41 219 Z",
    ...two(closed("40,117,2 46.5,121,2 46.5,172,2 40,177,2")),
    ...two(closed("30,4,2 44,13,3 41,17,2 29,8.5,2")),
    ...two(closed("31,266,2 45,256,3 42,252,2 30,261.5,2")),
  );
  k.line(
    T,
    ...two(open("27,8 31,36,30 36,66")),
    open("-40,230 -41,258,8 0,263,60 41,258,8 40,230"),
  );
  whole(
    k,
    F,
    "front",
    mirrored("0,80,60 37,77,9 46,52,5 50,45,8 50,20,6 44,11,5"),
    [0, 27],
  );
  k.tint(
    F,
    closed("-34,74,4 34,74,4 43,54,3 -43,54,3"),
    ...two(closed("26,34,2 46,36,3 47,43,3 28,41,2")),
    ...two(box(33, 0, 47, 12, 3)),
  );
  k.line(
    F,
    box(-20, 31, 20, 40, 3),
    open("-17,35.5 17,35.5"),
    box(-25, 15, 25, 22, 3),
    open("-46,49 0,52,60 46,49"),
  );
  whole(
    k,
    B,
    "rear",
    mirrored("0,80,60 37,77,9 46,54,5 50,47,8 50,22,6 44,12,5"),
    [0, 27],
  );
  k.tint(
    B,
    closed("-33,74,4 33,74,4 41,57,3 -41,57,3"),
    ...two(closed("24,39,2 46,40,3 47,48,3 26,47,2")),
    ...two(box(33, 0, 47, 13, 3)),
  );
  k.line(
    B,
    open("-45,51 0,54,60 45,51"),
    open("-49,30 0,32,60 49,30"),
    box(-10, 36, 10, 43, 1),
  );
  const body =
    "9,10,3 2,15,5 0.5,30,6 4,41,6 40,49,30 71,53,5 111,77,12 145,80,40 182,77,14 229,58,7 262,56,8 269.5,47,5 269,24,6 264,12,4 @212,17.5,20.5,-21.5,201.5 @52,17.5,20.5,-21.5,201.5";
  both(v, (side, S, Tm, Fm, Bm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("49,75,1 60,77,3 61,84,3 49,82,1"),
      [59, 80],
      {
        hit: box(39, 57, 85, 103),
      },
    );
    const clip = k.clip(S, closed(body));
    cuts(k, S, clip, side, [
      ["front_fender", "0,10 79,10 79,58 0,58", [52, 49], around([52, 49])],
      ["front_door", "79,10 139,10 139,80 79,80", [110, 35]],
      ["rear_door", "139,10 186,10 188,30 197,45 197,80 139,80", [165, 35]],
      [
        "rear_fender",
        "186,10 188,30 197,45 197,80 270,80 270,10",
        [224, 49],
        around([224, 49]),
      ],
    ]);
    wheel(k, S, `${side}_front_wheel`, 52, 17.5);
    wheel(k, S, `${side}_rear_wheel`, 212, 17.5);
    k.zone(
      `${side}_mirror`,
      S,
      closed("80,53,2 80,59.5,3 89,59.5,3 91,54,2"),
      [85, 56],
    );
    k.zone(
      `${side}_mirror`,
      Fm,
      closed("47,53,2 58,54,3 58,60,3 48,60,2"),
      [53, 57],
    );
    k.zone(
      `${side}_mirror`,
      Bm,
      closed("47,55,2 58,56,3 58,62,3 48,62,2"),
      [53, 59],
    );
    k.tint(
      S,
      closed("86,57,2 112,74,4 135,75,2 135,57.5,2"),
      closed("141,57.5,2 141,75,2 176,73.5,6 194,66,3 194,58.5,2"),
      closed("2,33,1 3.5,40,2 17,42.5,2 12,35.5,2"),
      closed("269,46,1 256,48.5,2 258,54.5,2 267,55,3"),
    );
    k.line(S, open("126,51 134,51.3"), open("181,52 189,52.3"));
  });
  return k.g;
}

function suv(): Geometry {
  const v = unfold(88, 240);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored(
      "0,0,40 30,2,16 44,12,14 48,46,20 47.5,120,60 48,190,20 46,228,10 38,239,8 0,240,60",
    ),
  );
  bands(k, T, top, 48, [
    ["hood", 62, 6],
    ["windshield", 108, 3],
    ["roof", 240, 0],
  ]);
  k.tint(
    T,
    "M -40 69 Q 0 58 40 69 L 35 106 Q 0 102 -35 106 Z",
    closed("-36,223,2 36,223,2 40,235,3 -40,235,3"),
    ...two(closed("38,110,2 45,114,2 45,208,2 39,214,2")),
    ...two(closed("29,4,2 42,12,3 39,16,2 28,8.5,2")),
  );
  k.line(T, ...two(open("26,8 30,34,30 34,62")), ...two(open("32,116 32,212")));
  whole(
    k,
    F,
    "front",
    mirrored("0,88,60 36,86,9 44,60,5 48,52,8 48,24,6 43,14,5"),
    [0, 30],
  );
  k.tint(
    F,
    closed("-33,82,4 33,82,4 41,62,3 -41,62,3"),
    ...two(closed("27,42,2 45,44,3 46,51,3 28,50,2")),
    ...two(box(33, 0, 47, 15, 3)),
  );
  k.line(
    F,
    box(-22, 36, 22, 50, 3),
    open("-19,40.5 19,40.5"),
    open("-19,45.5 19,45.5"),
    box(-26, 18, 26, 27, 3),
    open("-44,57 0,60,60 44,57"),
  );
  gate(
    k,
    B,
    48,
    mirrored("0,88,60 36,86,9 44,62,5 48,54,8 48,24,6 43,14,5"),
    "-40,38,4 40,38,4 42,62,4 35,85,8 -35,85,8 -42,62,4",
    38,
    [0, 53],
  );
  k.tint(
    B,
    closed("-32,81,4 32,81,4 38,64,3 -38,64,3"),
    ...two(closed("43,44,2 47.5,45,2 47.5,62,3 44,62,2")),
    ...two(box(33, 0, 47, 15, 3)),
  );
  k.line(B, box(-10, 43, 10, 50, 1), open("-12,58 12,58"));
  const body =
    "8,14,3 2,20,5 0.5,36,6 4,50,7 36,56,30 64,59,5 96,84,12 140,88,50 212,87,6 232,62,10 239.5,52,5 239,24,6 233,16,4 @190,19,22.5,-12.8,192.8 @48,19,22.5,-12.8,192.8";
  both(v, (side, S, Tm, Fm, Bm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("47,69,1 58,71,3 59,79,3 47,77,1"),
      [57, 75],
      { hit: box(34, 52, 80, 98) },
    );
    const clip = k.clip(S, closed(body));
    cuts(k, S, clip, side, [
      ["front_fender", "0,14 72,14 72,60 0,60", [48, 52], around([48, 52])],
      ["front_door", "72,14 124,14 124,88 62,88 62,60 72,60", [98, 40]],
      ["rear_door", "124,14 166,14 167,34 176,48 176,88 124,88", [148, 40]],
      ["rear_fender", "166,14 167,34 176,48 176,88 240,88 240,14", [206, 54]],
    ]);
    wheel(k, S, `${side}_front_wheel`, 48, 19);
    wheel(k, S, `${side}_rear_wheel`, 190, 19);
    k.zone(
      `${side}_mirror`,
      S,
      closed("73,61,2 73,68,3 82,68,3 84,62,2"),
      [78, 65],
    );
    k.zone(
      `${side}_mirror`,
      Fm,
      closed("45,61,2 56,62,3 56,68,3 46,68,2"),
      [51, 65],
    );
    k.zone(
      `${side}_mirror`,
      Bm,
      closed("45,63,2 56,64,3 56,70,3 46,70,2"),
      [51, 67],
    );
    k.tint(
      S,
      closed("77,62,2 99,80,4 120,82,2 120,62.5,2"),
      closed("126,62.5,2 126,82,2 172,81.5,2 172,63,2"),
      closed("179,63.5,2 179,81,2 206,80.5,4 223,66,3 220,64,2"),
      closed("2,40,1 3.5,48,2 17,51,2 12,43,2"),
      closed("239,46,1 230,48,2 231,62,2 236,60,3"),
    );
    k.line(S, open("112,56 119,56"), open("162,56.5 169,56.5"));
  });
  return k.g;
}

function van(): Geometry {
  const v = unfold(92, 236);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored(
      "0,0,60 30,1.5,14 41,9,10 43,40,20 43,200,40 42,230,7 36,236,6 0,236",
    ),
  );
  bands(k, T, top, 43, [
    ["windshield", 52, 3],
    ["roof", 236, 0],
  ]);
  k.tint(
    T,
    "M -37 13 Q 0 4 37 13 L 34 48 Q 0 44 -34 48 Z",
    ...two(closed("27,3.5,2 39,9,3 37,13,2 26,7,2")),
  );
  k.line(T, ...[84, 114, 144, 174, 204].map((s) => open(`-36,${s} 36,${s}`)));
  const outline = mirrored("0,92,80 36,90,8 41,62,5 43,52,6 43,20,6 39,12,5");
  whole(k, F, "front", outline, [0, 29]);
  k.tint(
    F,
    closed("-34,86,5 34,86,5 39,60,3 -39,60,3"),
    ...two(closed("22,40,2 40,41,3 41,50,3 23,49,2")),
    ...two(box(28, 0, 41, 13, 3)),
  );
  k.line(
    F,
    box(-17, 40, 17, 48, 2),
    open("-14,44 14,44"),
    box(-22, 16, 22, 24, 3),
    open("-42,34 0,35,60 42,34"),
  );
  gate(k, B, 43, outline, "-36,34,3 36,34,3 36,88,8 -36,88,8", 34, [0, 50]);
  k.tint(
    B,
    closed("-32,84,4 32,84,4 33,62,3 -33,62,3"),
    ...two(box(37.5, 40, 42, 64, 1.5)),
    ...two(box(28, 0, 41, 13, 3)),
  );
  k.line(B, box(-9, 40, 9, 47, 1), open("-8,56 8,56"));
  const body =
    "6,12,3 1,19,5 0.5,46,6 6,56,5 16,59,4 48,89,10 120,92,80 226,91,9 235.5,82,6 236,22,6 230,12,4 @186,16,19,-12.2,192.2 @40,16,19,-12.2,192.2";
  both(v, (side, S, Tm, Fm, Bm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("42,18,1 52,20,3 53,28,3 42,26,1"),
      [52, 23],
      { hit: box(29, 2, 75, 48) },
    );
    const clip = k.clip(S, closed(body));
    cuts(k, S, clip, side, [
      [
        "front_fender",
        "0,12 0,60 30,60 30,38.9 @40,16,25,113.6,-9.2",
        [15, 49],
        around([15, 49]),
      ],
      [
        "front_door",
        "30,38.9 30,60 14,60 14,92 88,92 88,12 64.7,12 @40,16,25,-9.2,113.6",
        [66, 52],
      ],
      ["rear_door", "88,12 152,12 152,92 88,92", [120, 44]],
      ["rear_fender", "152,12 236,12 236,92 152,92", [212, 50]],
    ]);
    wheel(k, S, `${side}_front_wheel`, 40, 16);
    wheel(k, S, `${side}_rear_wheel`, 186, 16);
    k.zone(
      `${side}_mirror`,
      S,
      closed("19,62,2 19,73,3 26,73,3 28,63,2"),
      [23, 68],
    );
    k.zone(
      `${side}_mirror`,
      Fm,
      closed("42,62,2 52,63,3 52,70,3 43,70,2"),
      [47, 66],
    );
    k.zone(
      `${side}_mirror`,
      Bm,
      closed("42,62,2 52,63,3 52,70,3 43,70,2"),
      [47, 66],
    );
    k.tint(
      S,
      closed("36,63,2 54,85,4 84,86,2 84,63,2"),
      closed("92,63,2 92,86,2 148,86,2 148,63,2"),
      closed("156,63,2 156,86,2 222,86,5 228,63,2"),
      closed("1,36,1 2,45,2 9,47,2 9,37,2"),
      closed("236,42 231,42,1 231,64,1 236,64"),
    );
    k.line(S, open("77,56 84,56"), open("93,56 100,56"), open("152,58 230,58"));
  });
  return k.g;
}

function pickup(): Geometry {
  const v = unfold(88, 262);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored(
      "0,0,40 30,2,16 43,12,12 46,46,20 45.5,120,60 46,200,30 46,258,5 40,262,4 0,262",
    ),
  );
  bands(k, T, top, 46, [
    ["hood", 62, 5],
    ["windshield", 108, 3],
    ["roof", 180, 0],
    ["bed", 262, 0],
  ]);
  k.tint(
    T,
    "M -38 69 Q 0 58 38 69 L 33 106 Q 0 102 -33 106 Z",
    closed("-32,172,1 32,172,1 35,178,1 -35,178,1"),
    ...two(closed("36,110,2 43,114,2 43,170,2 37,174,2")),
    ...two(closed("28,4,2 41,12,3 38,16,2 27,8.5,2")),
  );
  k.line(
    T,
    ...two(open("25,8 29,34,30 33,62")),
    box(-39, 186, 39, 256, 3),
    ...[-26, -13, 0, 13, 26].map((w) => open(`${w},192 ${w},250`)),
  );
  const outline = mirrored("0,88,60 34,86,9 42,66,5 46,58,8 46,28,6 41,18,5");
  whole(k, F, "front", outline, [0, 35]);
  k.tint(
    F,
    closed("-31,82,4 31,82,4 39,66,3 -39,66,3"),
    ...two(closed("26,46,2 44,48,3 45,56,3 27,55,2")),
    ...two(box(31, 0, 45, 19, 3)),
  );
  k.line(
    F,
    box(-22, 40, 22, 56, 3),
    open("-19,45.5 19,45.5"),
    open("-19,50.5 19,50.5"),
    box(-30, 21, 30, 31, 3),
    open("-42,62 0,64,60 42,62"),
  );
  gate(
    k,
    B,
    46,
    outline,
    "-39,38,2 39,38,2 39,63,2 46,64 46,88 -46,88 -46,64 -39,63,2",
    38,
    [0, 51],
  );
  k.tint(
    B,
    closed("-28,83,4 28,83,4 32,68,3 -32,68,3"),
    ...two(box(40, 40, 45.5, 62, 1.5)),
    ...two(box(31, 0, 45, 19, 3)),
  );
  k.line(B, box(-33, 42, 33, 60, 2), open("-6,56.5 6,56.5"));
  const body =
    "8,18,3 2,24,5 0.5,40,6 4,54,7 36,60,30 62,63,5 92,87,10 130,89,50 168,87,8 178,64,3 258,63,3 261.5,58,3 262,26,4 256,19,3 @203,19,22.5,-5,185 @50,19,22.5,-5,185";
  both(v, (side, S, Tm, Fm, Bm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("45,70,1 56,72,3 57,80,3 45,78,1"),
      [56, 75],
      { hit: box(33, 52, 79, 98) },
    );
    const clip = k.clip(S, closed(body));
    cuts(k, S, clip, side, [
      ["front_fender", "0,17 72,17 72,64 0,64", [50, 52], around([50, 52])],
      ["front_door", "72,17 126,17 126,89 62,89 62,64 72,64", [100, 42]],
      ["rear_door", "126,17 178,17 178,89 126,89", [152, 42]],
      ["bed_side", "178,17 262,17 262,65 178,65", [203, 52], around([203, 52])],
    ]);
    wheel(k, S, `${side}_front_wheel`, 50, 19);
    wheel(k, S, `${side}_rear_wheel`, 203, 19);
    k.zone(
      `${side}_mirror`,
      S,
      closed("73,65,2 73,72,3 82,72,3 84,66,2"),
      [78, 69],
    );
    k.zone(
      `${side}_mirror`,
      Fm,
      closed("43,65,2 54,66,3 54,72,3 44,72,2"),
      [49, 69],
    );
    k.zone(
      `${side}_mirror`,
      Bm,
      closed("43,65,2 54,66,3 54,72,3 44,72,2"),
      [49, 69],
    );
    k.tint(
      S,
      closed("77,67,2 95,83,4 122,84,2 122,67,2"),
      closed("130,67,2 130,84,2 162,83.5,4 171,68,2"),
      closed("2,42,1 3.5,51,2 16,54,2 12,45,2"),
      closed("262,46 255,46,1 255,60,1 261.5,60"),
    );
    k.line(
      S,
      open("114,60 121,60"),
      open("166,60 173,60"),
      open("180,58 258,58"),
    );
  });
  return k.g;
}

function truck(): Geometry {
  const v = unfold(98, 250);
  const { k, T, F, B } = v;
  const cab = k.clip(T, mirrored("0,0,60 26,1.5,12 35,10,10 35,74,3 0,74"));
  bands(k, T, cab, 35, [
    ["windshield", 24, 2, box(-35, -22, 35, 25.5)],
    ["roof", 74, 0],
  ]);
  whole(k, T, "cargo", box(-38, 82, 38, 250, 2), [0, 166]);
  k.tint(T, "M -30 7 Q 0 1 30 7 L 31 21 Q 0 17 -31 21 Z");
  k.line(
    T,
    ...two(open("12,74 12,82")),
    box(-34, 86, 34, 246, 1),
    ...[118, 150, 182, 214].map((s) => open(`-34,${s} 34,${s}`)),
  );
  whole(
    k,
    F,
    "front",
    mirrored("0,98 38,98,2 38,33,2 35,31 35,22,5 31,16,4"),
    [0, 40],
  );
  k.tint(
    F,
    closed("-27,70,4 27,70,4 31,50,3 -31,50,3"),
    ...two(box(19, 23, 31, 30, 2)),
    ...two(box(22, 0, 34, 16, 3)),
  );
  k.line(
    F,
    open("-35,48 -30,73,6 0,76,40 30,73,6 35,48"),
    box(-15, 33, 15, 42, 2),
    open("-12,37.5 12,37.5"),
    open("-35,21 35,21"),
  );
  whole(
    k,
    B,
    "rear",
    mirrored("0,98 38,98,2 38,31,2 30,31 30,18,2 0,18"),
    [0, 64],
  );
  k.tint(B, ...two(box(22, 21, 29, 27, 1)), ...two(box(13, 0, 36, 18, 3)));
  k.line(
    B,
    box(-35, 34, 35, 95, 1),
    open("0,34 0,95"),
    ...two(open("7,34 7,95")),
    ...two(open("24.5,0 24.5,18")),
  );
  both(v, (side, S, Tm, Fm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("35,4,1 46,2,2 47,9,2 35,11,1"),
      [45, 6],
      { hit: box(30, -18, 76, 28) },
    );
    const front = k.clip(
      S,
      closed(
        "5,16,3 1,22,4 0.5,42,5 4,48,4 16,73,8 45,76,30 75,74,4 77,20,2 @40,14,17,7,173",
      ),
    );
    k.zone(`${side}_front_door`, S, box(0, 16, 77, 76), [52, 49], {
      clip: front,
    });
    const load = k.clip(
      S,
      closed(
        "82,98,2 250,98,2 250,31 247,31 247,20,2 @200,14,17,20.7,159.3 77.5,20 77.5,31 82,31",
      ),
    );
    k.zone(`${side}_cargo_side`, S, box(77.5, 20, 250, 98), [165, 64], {
      clip: load,
    });
    wheel(k, S, `${side}_front_wheel`, 40, 14);
    wheel(k, S, `${side}_rear_wheel`, 200, 14);
    k.zone(
      `${side}_mirror`,
      S,
      closed("13,50,1 13,67,2 18,67,2 18,50,1"),
      [15, 58],
    );
    k.zone(`${side}_mirror`, Fm, box(36.5, 50, 41.5, 68, 1.5), [39, 59]);
    k.tint(
      S,
      closed("24,50,2 31,70,3 62,70,2 62,50,2"),
      box(1.5, 25, 7, 33, 1),
      box(104, 9, 134, 21, 4),
      box(245, 22, 249.5, 29, 1),
    );
    k.line(
      S,
      open("21,20 21,47 30,73"),
      open("67,20 67,74"),
      open("56,44 62,44"),
      open("82,35 250,35"),
      ...[110, 138, 166, 194, 222].map((s) => open(`${s},35 ${s},96`)),
    );
  });
  return k.g;
}

function tractor(): Geometry {
  const v = unfold(96, 252);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored("0,0,80 35,1,5 38,7,4 38,64,10 33,74,5 37,84,4 37,174,4 0,176"),
  );
  bands(k, T, top, 38, [
    ["hood", 82, 2],
    ["windshield", 104, 2, box(-37, 64, 37, 110)],
    ["roof", 176, 0],
  ]);
  k.zone("chassis", T, box(-13, 176, 13, 252, 2), [0, 192], {
    hit: box(-23, 177, 23, 252),
  });
  k.tint(T, "M -33 87 Q 0 83 33 87 L 33 101 Q 0 98 -33 101 Z");
  k.line(
    T,
    ...two(open("21,9 25,80")),
    open("-21,9 21,9"),
    ...two(open("27,24 36,28,6 36,62,6 28,66")),
    open("-36,128 36,128"),
    ring(0, 216, 12),
    ...two(open("3,217 3,228")),
    open("-13,184 13,184"),
    open("-13,246 13,246"),
  );
  whole(
    k,
    F,
    "front",
    mirrored("0,92,60 32,90,8 37,62,3 37,44,2 39,38,4 39,12,3 35,9,3"),
    [0, 40],
  );
  k.tint(
    F,
    ...two(closed("1.5,84,1 30,84,3 33,65,2 1.5,65,1")),
    ...two(box(23, 26, 36, 35, 2)),
    ...two(box(24, 0, 38, 11, 3)),
  );
  k.line(
    F,
    box(-17, 22, 17, 57, 3),
    ...[-8.5, 0, 8.5].map((w) => open(`${w},24 ${w},55`)),
    open("-22,56 -20,62,4 20,62,4 22,56"),
    ...two(open("17,20 39,20")),
  );
  whole(
    k,
    B,
    "rear",
    mirrored(
      "0,92,60 32,90,8 37,62,3 37,32,2 39,30,1 39,5,2 15,5,1 15,18 0,18",
    ),
    [0, 54],
  );
  k.tint(B, box(-12, 62, 12, 76, 2), ...two(box(18, 23, 36, 28, 1)));
  k.line(
    B,
    box(-30, 36, 30, 86, 3),
    ...two(open("15,30 39,30")),
    ...two(open("27,5 27,22")),
    ...two(open("13,18 13,30")),
  );
  both(v, (side, S, Tm, Fm, Bm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("37,88,1 47,86,2 48,94,2 37,96,1"),
      [46, 91],
      { hit: box(27, 68, 73, 114) },
    );
    const clip = k.clip(
      S,
      closed(
        "4,10,3 1,16,3 0.5,48,6 6,54,8 50,58,30 82,60,4 96,87,8 130,92,40 174,91,5 176,18,2 @44,16,19.5,6,174 22,13,3",
      ),
    );
    cuts(k, S, clip, side, [
      ["front_fender", "0,10 86,10 86,61 0,61", [44, 49], around([44, 49])],
      ["front_door", "86,10 176,10 176,92 80,92 80,61 86,61", [132, 46]],
    ]);
    const chassis = `${side}_chassis_side`;
    k.zone(chassis, S, closed("198,30 203,38,2 229,38,2 234,30"), [216, 49], {
      hit: box(177, 36, 252, 82),
    });
    k.zone(chassis, S, box(176, 18, 252, 30, 1), [214, 24]);
    wheel(k, S, `${side}_front_wheel`, 44, 16);
    const rear = `${side}_rear_wheel`;
    wheel(k, S, rear, 200, 16, box(177, -10, 256, 36));
    wheel(k, S, rear, 234, 16, "");
    k.zone(rear, Tm, box(15.5, 184, 39, 214, 3), [27, 199]);
    k.zone(rear, Tm, box(15.5, 218, 39, 248, 3), [27, 233]);
    k.line(Tm, open("27,186 27,212"), open("27,220 27,246"));
    k.zone(
      `${side}_mirror`,
      S,
      closed("84,62,1 84,80,2 89,80,2 89,62,1"),
      [86, 71],
    );
    k.zone(`${side}_mirror`, Fm, box(40, 58, 45, 78, 1.5), [42, 68]);
    k.zone(`${side}_mirror`, Bm, box(40, 58, 45, 78, 1.5), [42, 68]);
    k.tint(
      S,
      closed("92,64,2 100,83,3 122,83,2 122,64,2"),
      box(140, 66, 160, 80, 3),
      box(1.5, 30, 8, 40, 2),
      box(98, 7, 150, 18, 5),
    );
    k.line(
      S,
      open("8,52 80,57"),
      open("90,22 90,60"),
      open("127,22 127,89"),
      open("115,56 122,56"),
    );
  });
  return k.g;
}

function bus(): Geometry {
  const v = unfold(98, 330);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored("0,0,80 30,1.5,14 39,10,8 39,322,6 33,330,5 0,330"),
  );
  bands(k, T, top, 39, [
    ["windshield", 22, 3, box(-39, -22, 39, 25)],
    ["roof", 308, -3],
    ["rear_glass", 330, 0, box(-39, 305, 39, 352)],
  ]);
  k.tint(
    T,
    "M -35 9 Q 0 1 35 9 L 35 19 Q 0 12 -35 19 Z",
    "M -34 314 Q 0 317 34 314 L 34 324 Q 0 328 -34 324 Z",
  );
  k.line(
    T,
    box(-10, 84, 10, 106, 2),
    box(-10, 226, 10, 248, 2),
    box(-20, 138, 20, 192, 5),
    open("-13,150 13,150"),
    open("-13,180 13,180"),
    ...two(open("34,28 34,302")),
  );
  const outline = mirrored("0,98,80 33,96,8 38,82,5 39,22,5 35,12,4");
  whole(k, F, "front", outline, [0, 34]);
  k.tint(
    F,
    closed("-33,91,6 33,91,6 35,46,4 -35,46,4"),
    ...two(box(22, 22, 35, 29, 2)),
    ...two(box(24, 0, 37, 13, 3)),
  );
  k.line(
    F,
    open("0,46 0,91"),
    box(-20, 82, 20, 89, 1),
    box(-10, 26, 10, 33, 2),
    open("-38,20 38,20"),
    ...two(open("4,47 20,58")),
  );
  whole(k, B, "rear", outline, [0, 42]);
  k.tint(
    B,
    closed("-30,91,5 30,91,5 31,68,3 -31,68,3"),
    ...two(box(31, 36, 37, 58, 2)),
    ...two(box(17, 0, 38, 13, 3)),
  );
  k.line(
    B,
    box(-27, 24, 27, 58, 2),
    ...[32, 38, 44].map((h) => open(`-20,${h} 20,${h}`)),
    open("-38,20 38,20"),
  );
  both(v, (side, S, Tm, Fm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("37,3,1 46,-3,2 50,2,2 40,9,1"),
      [45, 2],
      { hit: box(31, -22, 79, 24) },
    );
    const clip = k.clip(
      S,
      closed(
        "5,13,3 1,19,4 0.5,42,6 5,92,10 60,98,80 322,97,8 329.5,88,6 330,20,4 325,13,3 @262,15.5,18.5,-7.8,187.8 @58,15.5,18.5,-7.8,187.8",
      ),
    );
    cuts(k, S, clip, side, [
      ["front_side", "0,13 110,13 110,98 0,98", [96, 43]],
      ["middle_side", "110,13 220,13 220,98 110,98", [165, 43]],
      ["rear_side", "220,13 330,13 330,98 220,98", [304, 43]],
    ]);
    wheel(k, S, `${side}_front_wheel`, 58, 15.5);
    wheel(k, S, `${side}_rear_wheel`, 262, 15.5);
    k.zone(
      `${side}_mirror`,
      Fm,
      closed("40,66,1 40,84,2 46,84,2 46,66,1"),
      [43, 75],
    );
    k.tint(
      S,
      ...[0, 1, 2, 3, 4, 5, 6].map((i) =>
        box(46 + 39 * i, 54, 82 + 39 * i, 87, 2),
      ),
      box(1.5, 24, 6, 32, 1),
      box(325, 30, 329.5, 44, 1),
    );
    k.line(
      S,
      open("6,50 326,50"),
      box(84, 17, 238, 40, 1),
      ...[122.5, 161, 199.5].map((s) => open(`${s},17 ${s},40`)),
      ...[24, 30, 36].map((h) => open(`294,${h} 322,${h}`)),
    );
    if (side === "left") {
      k.tint(S, closed("9,54,2 12,86,3 40,87,2 40,54,2"));
      return;
    }
    k.tint(
      S,
      closed("8,54,2 11,86,3 17,86,1 17,54,1"),
      box(22, 42, 30, 85, 1),
      box(32, 42, 40, 85, 1),
    );
    k.line(S, box(20, 15, 42, 88, 1), open("31,15 31,88"));
  });
  return k.g;
}

function motorcycle(): Geometry {
  const v = unfold(110, 210, { margin: 8, faces: false });
  const { k, T } = v;
  k.zone(
    "front",
    T,
    closed("-5.5,1,5 5.5,1,5 8,28,3 11,44,4 11,58,4 -11,58,4 -11,44,4 -8,28,3"),
    [0, 24],
    { hit: `${box(-23, -10, 23, 40)} ${box(-14, 40, 14, 58)}` },
  );
  k.zone(
    "rear",
    T,
    closed("-9,172,3 9,172,3 10,196,4 5,208,4 -5,208,4 -10,196,4"),
    [0, 188],
    { hit: box(-23, 170, 23, 218) },
  );
  k.zone(
    "tank",
    T,
    closed("-11,70,6 11,70,6 15,92,8 11,118,5 -11,118,5 -15,92,8"),
    [0, 97],
    { hit: box(-23, 74, 23, 120) },
  );
  k.zone(
    "seat",
    T,
    closed("-10,118,4 10,118,4 13,140,6 10,172,5 -10,172,5 -13,140,6"),
    [0, 146],
    { hit: box(-23, 120, 23, 170) },
  );
  k.zone(
    "handlebar",
    T,
    closed("-36,70,2 -8,60,4 8,60,4 36,70,2 36,78,2 8,68,4 -8,68,4 -36,78,2"),
    [0, 64],
    {
      hit: `${box(14, 56, 36, 97)} ${box(-36, 56, -14, 97)} ${box(-14, 51, 14, 77.5)}`,
    },
  );
  k.zone("handlebar", T, closed("-8,55,3 8,55,3 9,71,3 -9,71,3"), [0, 63]);
  k.tint(T, ring(0, 50, 6), closed("-7,195,2 7,195,2 6,200,2 -6,200,2"));
  k.line(
    T,
    closed("-8,12,4 8,12,4 8.5,42,3 -8.5,42,3"),
    ring(0, 84, 3.5),
    open("-11,150 0,153,20 11,150"),
  );
  // The side view's parts, each its own shape, after the crankcase: it holds the side's mark.
  const crankcase = closed(
    "84,24,6 116,24,6 125,36,6 121,52,5 98,55,4 80,47,5 76,34,5",
  );
  const parts: [spec: string, at: Point][] = [
    ["@176,31,35.5,12,104 @176,31,32,104,12", [198, 57]],
    ["@32,31,35.5,28,128 @32,31,32,128,28", [49, 60]],
    ["120,45,2 176,35,2 178,27,2 120,37,2", [150, 36]],
    ["158,35,1 163,36,1 153,79,1 148,78,1", [156, 57]],
    ["80,49,2 97,55,2 92,75,3 73,70,3", [85, 62]],
    ["118,78,3 142,78,3 134,58,4 120,56,3", [128, 68]],
    ["150,80,2 185,83,3 189,75,3 177,68,4 152,70,3", [168, 76]],
    ["61,90,1 65,89,1 80,51,1 76,50,1", [70, 70]],
    ["67,82,4 71,96,6 90,102,12 114,92,6 116,81,3 72,78,4", [92, 90]],
    [
      "114,90,3 132,86,8 152,88,6 180,93,4 184,88,3 176,81,4 116,80,3",
      [148, 85],
    ],
    ["29,32,2 35,30,2 64,91,2 58,94,2", [46, 62]],
    ["@50,88,8,0,360", [50, 88]],
    ["60,93,1 64,92,1 71,100,2 82,99,2 82,103,2 69,104,2", [72, 101]],
  ];
  const spokes = (s: number) =>
    [18, 90, 162, 234, 306].map((deg) =>
      open(`${onArc([s, 31, 5], deg)} ${onArc([s, 31, 23], deg)}`),
    );
  both(v, (side, S, Tm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("24,57,2 35,51,3 39,56,3 28,62,2"),
      [32, 56],
      { hit: box(19, 24, 65, 70) },
    );
    for (const [zone, s] of [
      ["front_wheel", 32],
      ["rear_wheel", 176],
    ] as const) {
      k.zone(zone, S, ring(s, 31, 31), [s, 13], {
        hit: box(s - 13.5, 0, s + 13.5, 26.5),
      });
      k.line(S, ring(s, 31, 23), ring(s, 31, 4.5), ...spokes(s));
    }
    whole(k, S, `${side}_side`, crankcase, [101, 39], box(78, 25, 124, 72));
    for (const [spec, at] of parts) k.zone(`${side}_side`, S, closed(spec), at);
    k.zone(
      `${side}_mirror`,
      S,
      closed("71,107,2 76,112,3 82,109,2 77,104,2"),
      [76, 108],
    );
    k.tint(
      S,
      closed("44,82,3 41,88,5 44,94,3 46.5,88,3"),
      closed("186,75,1 192,76,2 191,82,2 185,82,1"),
    );
    k.line(
      S,
      ring(32, 31, 12),
      ring(104, 38, 8),
      ring(89, 35, 4),
      open("79,56 94,61"),
      open("77.5,61 93,66"),
      open("76,66 92,71"),
      open("76,85 100,87,12 112,84"),
      open("73,103 75,107"),
    );
    if (side === "left") return;
    const pipe =
      "71,68,1 69,30,12 84,19,8 117,19 117,24.5 86,24.5,6 75.5,32,6 76.5,69,1";
    k.zone(
      "exhaust",
      S,
      `${closed("116,19,3 204,27,6 203,41,6 116,29,3")} ${closed(pipe)}`,
      [165, 29.5],
      { hit: closed("116,12 209,16 208,50 116,40") },
    );
  });
  return k.g;
}

function quad(): Geometry {
  const v = unfold(92, 176, { faces: false });
  const { k, T } = v;
  const body =
    "4,44,3 6,57,4 42,62,5 54,72,4 58,89,3 67,92,3 71,81,3 86,77,6 98,71,5 136,71,6 147,65,3 172,63,3 175,54,3 172,39,2 @142,26,31,22,165 108,24,3 70,24,3 @34,26,31,15,160";
  both(v, (side, S, Tm) => {
    wheel(k, S, `${side}_front_wheel`, 34, 26);
    wheel(k, S, `${side}_rear_wheel`, 142, 26);
    whole(k, S, `${side}_side`, closed(body), [90, 48]);
    k.zone(
      `${side}_side`,
      Tm,
      closed("16,60,3 30,58,3 30,116,3 16,118,3"),
      [23, 88],
    );
    k.zone(`${side}_front_wheel`, Tm, box(30, 8, 46, 58, 6), [38, 33]);
    k.zone(`${side}_rear_wheel`, Tm, box(27, 118, 46, 170, 7), [36, 144]);
    k.tint(S, closed("4,46,1 4,54,2 12,56,2 12,47,1"));
    k.line(S, open("86,77 98,64,4 136,64,4 147,66"), box(76, 30, 106, 58, 4));
  });
  k.zone(
    "front",
    T,
    closed("-28,3,8 28,3,8 31,30,6 30,56,6 -30,56,6 -31,30,6"),
    [0, 28],
  );
  k.zone(
    "rear",
    T,
    closed(
      "-28,120,8 -17,126,4 -15,144,3 15,144,3 17,126,4 28,120,8 30,150,6 26,173,8 -26,173,8 -30,150,6",
    ),
    [0, 160],
  );
  k.zone(
    "seat",
    T,
    closed("-13,96,5 13,96,5 15,120,5 13,146,6 -13,146,6 -15,120,5"),
    [0, 121],
    { hit: box(-23, 98, 23, 144) },
  );
  k.zone("handlebar", T, closed("-11,50,3 11,50,3 14,96,4 -14,96,4"), [0, 76], {
    hit: box(-23, 50, 23, 96),
  });
  k.zone(
    "handlebar",
    T,
    closed("-42,66,2 -8,58,4 8,58,4 42,66,2 42,73,2 8,66,4 -8,66,4 -42,73,2"),
    [0, 62],
  );
  k.tint(T, ...two(closed("13,2.5,1 24,3,2 25,8,2 14,7,1")));
  k.line(
    T,
    box(-20, 10, 20, 32, 3),
    open("-20,17.5 20,17.5"),
    open("-20,24.5 20,24.5"),
    box(-20, 148, 20, 170, 3),
    open("-20,155.5 20,155.5"),
    open("-20,163 20,163"),
  );
  return k.g;
}

function other(): Geometry {
  const v = unfold(86, 220);
  const { k, T, F, B } = v;
  whole(
    k,
    T,
    "top",
    mirrored("0,0 42,0,10 50,10,8 50,210,8 42,220,10 0,220"),
    [0, 110],
  );
  k.line(T, box(-40, 64, 40, 158, 6));
  const outline = mirrored("0,84 38,84,8 40,56,3 50,52,5 50,22,5 45,14,4");
  const glass = closed("-34,79,4 34,79,4 36,60,2 -36,60,2");
  whole(k, F, "front", outline, [0, 34]);
  k.tint(
    F,
    glass,
    ...two(box(34, 34, 46, 42, 2)),
    ...two(box(32, 0, 46, 15, 3)),
  );
  whole(k, B, "rear", outline, [0, 34]);
  k.tint(
    B,
    glass,
    ...two(box(36, 34, 46, 44, 2)),
    ...two(box(32, 0, 46, 15, 3)),
  );
  const body =
    "6,14,3 2,20,4 2,50,8 58,56,4 68,84,8 150,84,8 160,56,4 214,54,5 218,20,4 214,14,3 @172,17,20,-8.6,188.6 @48,17,20,-8.6,188.6";
  both(v, (side, S) => {
    whole(k, S, `${side}_side`, closed(body), [110, 40]);
    k.tint(
      S,
      ring(48, 17, 17),
      ring(172, 17, 17),
      closed("74,60,2 76,79,3 144,79,3 146,60,2"),
    );
    k.line(S, ring(48, 17, 9), ring(172, 17, 9), open("110,22 110,56"));
  });
  return k.g;
}

export const GEOMETRY: Record<Drawing, Geometry> = {
  car: car(),
  suv: suv(),
  van: van(),
  pickup: pickup(),
  truck: truck(),
  tractor: tractor(),
  bus: bus(),
  motorcycle: motorcycle(),
  quad: quad(),
  other: other(),
};

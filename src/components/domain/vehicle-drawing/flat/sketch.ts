// The drawings still unfolded (docs/f2.md, R8): in units of one CSS pixel at 328 px wide.

/** One shape of a zone: `at` holds its mark, `hit` widens a small part, `clip` cuts it to an outline. */
export type ZoneShape = {
  zone: string;
  d: string;
  at: [number, number];
  hit?: string;
  clip?: number;
};
/** A drawing: its outlines (`clips`), zones, and the details over them: `tint` filled, `lines` stroked. */
export type Geometry = {
  width: number;
  height: number;
  clips: string[];
  zones: ZoneShape[];
  tint: string[];
  lines: string[];
  labels: { text: string; at: [number, number] }[];
};

export type Point = readonly [number, number];
/** Where a view sits in the drawing: its own coordinates to the drawing's. */
type Frame = (x: number, y: number) => [number, number];
type Node = { arc: boolean; v: number[] };

const WIDTH = 328;
const MID = WIDTH / 2;
const n = (v: number) => String(Math.round(v * 10) / 10);
const xy = ([x, y]: Point) => `${n(x)} ${n(y)}`;
const PAIR = /(-?[\d.]+) (-?[\d.]+)/g;

const rad = (deg: number) => (deg * Math.PI) / 180;
export const onArc = ([cx, cy, r]: number[], deg: number): Point => [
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

export const closed = (spec: string) => draw(parse(spec), true);
export const open = (spec: string) => draw(parse(spec), false);
/** A closed outline from its right half, listed from the top of the axis to its foot. */
export function mirrored(spec: string) {
  const half = parse(spec);
  const other = half
    .filter(({ v }) => v[0] !== 0)
    .reverse()
    .map(({ arc, v }) => ({ arc, v: [-v[0], ...v.slice(1)] }));
  return draw([...half, ...other], true);
}
export const box = (x0: number, y0: number, x1: number, y1: number, r = 0) =>
  closed(`${x0},${y0},${r} ${x1},${y0},${r} ${x1},${y1},${r} ${x0},${y1},${r}`);
export const ring = (cx: number, cy: number, r: number) =>
  closed(`@${cx},${cy},${r},0,360`);
const flipX = (d: string) => d.replace(PAIR, (_, x, y) => `${n(-x)} ${y}`);
/** A detail and its mirror image. */
export const two = (d: string) => [d, flipX(d)];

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
export function unfold(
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
export function both(
  v: Views,
  fn: (side: Side, S: Frame, T: Frame, F: Frame, B: Frame) => void,
) {
  fn("left", v.L, flip(v.T), flip(v.F), flip(v.B));
  fn("right", v.R, v.T, v.F, v.B);
}

/** The top view's zones, front to back, each ending at its cut. */
export function bands(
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
export function cuts(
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
export const around = ([s, h]: Point) => box(s - 14, h - 13, s + 14, h + 13.5);

// A wheel from the side, its rim and hub; a small one takes taps from the ground under it too.
export function wheel(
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
export function whole(
  k: Sketch,
  f: Frame,
  zone: string,
  outline: string,
  at: Point,
  hit?: string,
) {
  k.zone(zone, f, outline, at, { clip: k.clip(f, outline), hit });
}

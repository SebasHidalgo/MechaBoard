import { Euler, Quaternion, Vector3 } from "three";
import {
  type CameraKey,
  type Chapter,
  type PartKey,
  type ScalarKey,
  type Timeline,
  type Vec3,
  clamp01,
  easeInOut,
  span,
} from "./timeline";

export type Quat = [number, number, number, number];
export type Rest = Record<string, { position: Vec3; quaternion?: Quat }>;

export type PartState = { position: Vec3; quaternion: Quat; visible: boolean };

export type StoryState = {
  p: number;
  chapter: number;
  chapterT: number;
  parts: Record<string, PartState>;
  model: { position: Vec3; quaternion: Quat };
  camera: { position: Vec3; target: Vec3; fov: number };
  glow: number;
  light: number;
  highlight: { part: string | null; amount: number };
};

const Z: Vec3 = [0, 0, 0];

function locate<T extends { p: number }>(keys: T[], p: number) {
  if (p <= keys[0].p) return { a: keys[0], b: keys[0], e: 0 };
  const last = keys[keys.length - 1];
  if (p >= last.p) return { a: last, b: last, e: 0 };
  let i = 0;
  while (i < keys.length - 2 && p >= keys[i + 1].p) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const u = b.p > a.p ? (p - a.p) / (b.p - a.p) : 1;
  return { a, b, e: easeInOut(clamp01(u)) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export function sampleKeys(
  keys: PartKey[],
  p: number,
): { pos: Vec3; rot: Vec3 } {
  if (!keys.length) return { pos: Z, rot: Z };
  const { a, b, e } = locate(keys, p);
  const pa = a.pos ?? Z;
  const pb = b.pos ?? Z;
  let pos: Vec3;
  if (b.via && a !== b) {
    // Quadratic Bézier through a control point lifted off the chord.
    const c = lerp3(pa, pb, 0.5).map((v, k) => v + b.via![k]) as Vec3;
    const s = 1 - e;
    pos = [0, 1, 2].map(
      (k) => s * s * pa[k] + 2 * s * e * c[k] + e * e * pb[k],
    ) as Vec3;
  } else pos = lerp3(pa, pb, e);
  return { pos, rot: lerp3(a.rot ?? Z, b.rot ?? Z, e) };
}

export function sampleScalar(keys: ScalarKey[], p: number) {
  if (!keys.length) return 0;
  const { a, b, e } = locate(keys, p);
  return lerp(a.v, b.v, e);
}

function toSpherical(c: CameraKey) {
  const x = c.position[0] - c.target[0];
  const y = c.position[1] - c.target[1];
  const z = c.position[2] - c.target[2];
  const r = Math.hypot(x, y, z);
  return { r, az: Math.atan2(x, z), el: Math.asin(y / r) };
}

export function sampleCamera(keys: CameraKey[], p: number) {
  const { a, b, e } = locate(keys, p);
  const sa = toSpherical(a);
  const sb = toSpherical(b);
  let d = sb.az - sa.az;
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  const r = lerp(sa.r, sb.r, e);
  const az = sa.az + d * e;
  const el = lerp(sa.el, sb.el, e);
  const target = lerp3(a.target, b.target, e);
  const position: Vec3 = [
    target[0] + r * Math.cos(el) * Math.sin(az),
    target[1] + r * Math.sin(el),
    target[2] + r * Math.cos(el) * Math.cos(az),
  ];
  return { position, target, fov: lerp(a.fov, b.fov, e) };
}

export function chapterAt(chapters: Chapter[], p: number) {
  let i = 0;
  chapters.forEach((c, k) => p >= c.start && (i = k));
  const c = chapters[i];
  return { index: i, t: span(p, c.start, c.end) };
}

// Fade length for story cards, in progress units.
export const CARD_FADE = 0.025;

// 0..1 visibility of a chapter's card; sequential, never overlapping.
export function cardVisibility(chapters: Chapter[], i: number, p: number) {
  const c = chapters[i];
  const f = Math.min(CARD_FADE, (c.end - c.start) * 0.25);
  const fin = i === 0 ? 1 : span(p, c.start, c.start + f);
  const fout = i === chapters.length - 1 ? 0 : span(p, c.end - f, c.end);
  return easeInOut(clamp01(fin)) * (1 - easeInOut(clamp01(fout)));
}

const e1 = new Euler();
const q1 = new Quaternion();
const q2 = new Quaternion();
const q3 = new Quaternion();
const v1 = new Vector3();

const quat = (r: Vec3, out: Quaternion) =>
  out.setFromEuler(e1.set(r[0], r[1], r[2]));

export function evaluate(tl: Timeline, p: number, rest: Rest): StoryState {
  const x = clamp01(p);
  const parts: Record<string, PartState> = {};
  const grouped = new Map<string, Timeline["groups"][number]>();
  for (const g of tl.groups) for (const n of g.parts) grouped.set(n, g);

  for (const [name, r] of Object.entries(rest)) {
    const track = tl.parts[name];
    const local = track ? sampleKeys(track.keys, x) : { pos: Z, rot: Z };
    const restQ = r.quaternion ?? [0, 0, 0, 1];
    q2.set(restQ[0], restQ[1], restQ[2], restQ[3]);
    quat(local.rot, q1).multiply(q2);
    v1.set(
      r.position[0] + local.pos[0],
      r.position[1] + local.pos[1],
      r.position[2] + local.pos[2],
    );
    const g = grouped.get(name);
    if (g) {
      const gs = sampleKeys(g.keys, x);
      quat(gs.rot, q3);
      v1.sub(new Vector3(...g.pivot))
        .applyQuaternion(q3)
        .add(new Vector3(...g.pivot))
        .add(new Vector3(...gs.pos));
      q1.premultiply(q3);
    }
    const visible =
      !track?.visible ||
      track.visible.some(([a, b]) => x >= a && (b >= 1 ? x <= b : x < b));
    parts[name] = {
      position: [v1.x, v1.y, v1.z],
      quaternion: [q1.x, q1.y, q1.z, q1.w],
      visible,
    };
  }

  const m = sampleKeys(tl.model, x);
  quat(m.rot, q1);
  const ch = chapterAt(tl.chapters, x);
  const c = tl.chapters[ch.index];
  const hl = c.highlight?.find((n) => n in rest) ?? null;
  const len = c.end - c.start;
  const amount = hl
    ? easeInOut(span(x, c.start, c.start + len * 0.3)) *
      (1 - easeInOut(span(x, c.end - len * 0.2, c.end)))
    : 0;

  return {
    p: x,
    chapter: ch.index,
    chapterT: ch.t,
    parts,
    model: { position: m.pos, quaternion: [q1.x, q1.y, q1.z, q1.w] },
    camera: sampleCamera(tl.camera, x),
    glow: clamp01(sampleScalar(tl.glow, x)),
    light: sampleScalar(tl.light, x),
    highlight: { part: hl, amount },
  };
}

export function restFromExplode(parts: Record<string, { centre: Vec3 }>): Rest {
  return Object.fromEntries(
    Object.entries(parts).map(([k, v]) => [k, { position: v.centre }]),
  );
}

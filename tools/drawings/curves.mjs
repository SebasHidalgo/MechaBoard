// Curves for the damage drawings: a point list to cubic segments, and those through any projection to an SVG path.

const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const len = (a) => Math.hypot(...a);
const rad = (d) => (d * Math.PI) / 180;

const line = (a, b) => ({ line: true, p: [a, a, b, b] });
const arc = ([cx, cy, r, from, to]) => {
  const steps = Math.ceil(Math.abs(to - from) / 60);
  const step = rad((to - from) / steps);
  const k = (4 / 3) * Math.tan(step / 4) * r;
  return Array.from({ length: steps }, (_, i) => {
    const a = rad(from) + i * step;
    const b = a + step;
    const p = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const q = [cx + r * Math.cos(b), cy + r * Math.sin(b)];
    return {
      p: [
        p,
        [p[0] - k * Math.sin(a), p[1] + k * Math.cos(a)],
        [q[0] + k * Math.sin(b), q[1] - k * Math.cos(b)],
        q,
      ],
    };
  });
};

// «x,y» a point the curve passes smoothly, «x,y!» a corner, «x,y,r» a rounded corner, «@cx,cy,r,from,to» an arc.
const parse = (spec) =>
  spec
    .trim()
    .split(/\s+/)
    .map((t) => {
      if (t.startsWith("@")) return { arc: t.slice(1).split(",").map(Number) };
      const v = t.replace("!", "").split(",").map(Number);
      return {
        p: v.slice(0, 2),
        corner: t.endsWith("!") || v.length > 2,
        r: v[2],
      };
    });

function smooth(pts, periodic) {
  const n = pts.length;
  if (n === 2) return [line(...pts)];
  const at = (i) => pts[(i + n) % n];
  const count = periodic ? n : n - 1;
  const d = Array.from(
    { length: count },
    (_, i) => len(sub(at(i + 1), at(i))) || 1e-6,
  );
  const D = (i) => d[(i + count) % count];
  const m = pts.map((p, i) => {
    if (!periodic && (i === 0 || i === n - 1)) return null;
    const a = sub(p, at(i - 1)).map((v) => v / D(i - 1));
    const b = sub(at(i + 1), p).map((v) => v / D(i));
    return a.map((v, k) => (v * D(i) + b[k] * D(i - 1)) / (D(i) + D(i - 1)));
  });
  if (!periodic) {
    m[0] = sub(pts[1], pts[0]).map((v, k) => (2 * v) / d[0] - m[1][k]);
    m[n - 1] = sub(pts[n - 1], pts[n - 2]).map(
      (v, k) => (2 * v) / d[n - 2] - m[n - 2][k],
    );
  }
  return Array.from({ length: count }, (_, i) => ({
    p: [
      at(i),
      add(at(i), m[i], d[i] / 3),
      add(at(i + 1), m[(i + 1) % n], -d[i] / 3),
      at(i + 1),
    ],
  }));
}

/** Nodes to cubic segments, closed or open. */
export function segments(spec, closed = true) {
  const nodes = typeof spec === "string" ? parse(spec) : spec;
  const flat = [];
  nodes.forEach((n, i) => {
    if (n.arc) {
      const s = arc(n.arc);
      flat.push(
        { p: s[0].p[0], corner: true, next: s },
        { p: s.at(-1).p[3], corner: true },
      );
    } else if (n.r) {
      const near = (m, end) =>
        m.arc ? arc(m.arc).at(end ? -1 : 0).p[end ? 3 : 0] : m.p;
      const to = (q) => {
        const v = sub(q, n.p);
        return add(n.p, v, Math.min(n.r, len(v) / 2) / len(v));
      };
      const a = to(near(nodes.at(i - 1), true));
      const b = to(near(nodes[(i + 1) % nodes.length], false));
      const c = (q) => add(q, sub(n.p, q), 2 / 3);
      flat.push(
        { p: a, corner: true, next: [{ p: [a, c(a), c(b), b] }] },
        { p: b, corner: true },
      );
    } else flat.push(n);
  });
  if (closed && !flat.some((n) => n.corner))
    return smooth(
      flat.map((n) => n.p),
      true,
    );
  if (closed) {
    const first = flat.findIndex((n) => n.corner);
    flat.push(...flat.splice(0, first));
    flat.push({ p: flat[0].p, corner: true });
  }
  const out = [];
  let run = [flat[0].p];
  for (let i = 0; i < flat.length - 1; i++) {
    if (flat[i].next) {
      out.push(...flat[i].next);
      run = [flat[i + 1].p];
      continue;
    }
    run.push(flat[i + 1].p);
    if (flat[i + 1].corner || i === flat.length - 2) {
      out.push(...smooth(run, false));
      run = [flat[i + 1].p];
    }
  }
  return out;
}

const bez = ([a, b, c, d], t) => {
  const s = 1 - t;
  return a.map(
    (v, i) =>
      s * s * s * v +
      3 * s * s * t * b[i] +
      3 * s * t * t * c[i] +
      t * t * t * d[i],
  );
};
const split = ([a, b, c, d], t) => {
  const m = (p, q) => p.map((v, i) => v + (q[i] - v) * t);
  const [ab, bc, cd] = [m(a, b), m(b, c), m(c, d)];
  const [abc, bcd] = [m(ab, bc), m(bc, cd)];
  const mid = m(abc, bcd);
  return [
    [a, ab, abc, mid],
    [mid, bcd, cd, d],
  ];
};
const even = (s) =>
  s.line
    ? [
        s.p[0],
        add(s.p[0], sub(s.p[3], s.p[0]), 1 / 3),
        add(s.p[0], sub(s.p[3], s.p[0]), 2 / 3),
        s.p[3],
      ]
    : s.p;
/** What of a path is on the seen side of a limit on one of its coordinates; a closed one closes along the limit. */
export function cutAt(segs, axis, limit, sign, closed) {
  const seen = (p) => (p[axis] - limit) * sign;
  const out = [];
  for (const s of segs) {
    let rest = even(s);
    let from = 0;
    const steps = 16;
    const keep = (p) => {
      if (seen(bez(p, 0.5)) < 0) return;
      const last = out.at(-1)?.p[3];
      if (last && closed && len(sub(p[0], last)) > 1e-3)
        out.push(line(last, p[0]));
      out.push({ p, line: s.line && false });
    };
    for (let i = 1; i <= steps; i++) {
      const at = (t) => seen(bez(even(s), t));
      let [a, b] = [(i - 1) / steps, i / steps];
      if (Math.sign(at(a) + 1e-9) === Math.sign(at(b) + 1e-9)) continue;
      const rising = at(b) > at(a);
      for (let k = 0; k < 24; k++) {
        const m = (a + b) / 2;
        if (at(m) > 0 === rising) b = m;
        else a = m;
      }
      const [head, tail] = split(rest, (b - from) / (1 - from));
      keep(head);
      rest = tail;
      from = b;
    }
    keep(rest);
  }
  if (closed && out.length && len(sub(out[0].p[0], out.at(-1).p[3])) > 1e-3)
    out.push(line(out.at(-1).p[3], out[0].p[0]));
  return out;
}

const TOL = 0.12;
const tenths = (p) => p.map((v) => Math.round(v * 10));
const word = (list) =>
  list
    .map((v) => String(v / 10).replace(/^(-?)0\./, "$1."))
    .reduce((s, v) => s + (s && !v.startsWith("-") ? " " : "") + v, "");

/** Segments through a projection, as few cubics as keep within a tenth of a pixel. */
export function path(segs, project, closed = true) {
  let d = "";
  let last = null;
  // Relative steps from where the pen really is, so rounding never adds up.
  let pen = [0, 0];
  const step = (p) => tenths(p).map((v, i) => v - pen[i]);
  const emit = (p0, c1, c2, p1) => {
    if (!last || len(sub(p0, last)) > 0.05) {
      pen = tenths(p0);
      d += `M${word(pen)}`;
    }
    const L = len(sub(p1, p0));
    const off = (c) =>
      L < 1e-6
        ? len(sub(c, p0))
        : Math.abs(
            (c[0] - p0[0]) * (p1[1] - p0[1]) - (c[1] - p0[1]) * (p1[0] - p0[0]),
          ) / L;
    last = p1;
    if (L < 0.12 && off(c1) < 0.12 && off(c2) < 0.12) return;
    const straight = off(c1) < 0.08 && off(c2) < 0.08;
    d += straight
      ? `l${word(step(p1))}`
      : `c${word([...step(c1), ...step(c2), ...step(p1)])}`;
    pen = tenths(p1);
  };
  const fit = (p, a, b, depth) => {
    const at = (t) => project(bez(p, a + (b - a) * t));
    const [p0, p1, p2, p3] = [at(0), at(1 / 3), at(2 / 3), at(1)];
    const c1 = p0.map(
      (v, i) => (-5 * v + 18 * p1[i] - 9 * p2[i] + 2 * p3[i]) / 6,
    );
    const c2 = p0.map(
      (v, i) => (2 * v - 9 * p1[i] + 18 * p2[i] - 5 * p3[i]) / 6,
    );
    const worst = Math.max(
      ...[1 / 6, 0.5, 5 / 6].map((t) =>
        len(sub(bez([p0, c1, c2, p3], t), at(t))),
      ),
    );
    if (worst > TOL && depth < 6) {
      const mid = (a + b) / 2;
      fit(p, a, mid, depth + 1);
      fit(p, mid, b, depth + 1);
    } else emit(p0, c1, c2, p3);
  };
  for (const s of segs) fit(even(s), 0, 1, 0);
  return d && d + (closed ? "Z" : "");
}

/** The outline round some points already on the screen, its corners rounded. */
export function hull(points, r) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length > 1) {
        const [a, b] = h.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0)
          break;
        h.pop();
      }
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const ring = [...half(pts), ...half(pts.reverse())];
  return segments(ring.map((p) => ({ p, corner: true, r })));
}

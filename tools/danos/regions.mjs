// What of each part a view really shows, once the nearer parts cover it: its outline, and how big a thumb it takes.

const FINE = 6;
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)/g;

/** A path as `path()` writes it (M, then relative l and c), as rings of points. */
function rings(d) {
  const out = [];
  let pen = [0, 0];
  for (const [, letter, rest] of d.matchAll(/([MlchvZ])([^MlchvZ]*)/g)) {
    const n = (rest.match(NUMBER) ?? []).map(Number);
    if (letter === "M") {
      pen = n.slice(0, 2);
      out.push([pen]);
    } else if (letter === "l") {
      pen = [pen[0] + n[0], pen[1] + n[1]];
      out.at(-1).push(pen);
    } else if (letter === "c") {
      const p = [0, 2, 4].map((i) => [pen[0] + n[i], pen[1] + n[i + 1]]);
      for (let k = 1; k <= 12; k++) {
        const t = k / 12;
        const s = 1 - t;
        out
          .at(-1)
          .push(
            [0, 1].map(
              (i) =>
                s ** 3 * pen[i] +
                3 * s * s * t * p[0][i] +
                3 * s * t * t * p[1][i] +
                t ** 3 * p[2][i],
            ),
          );
      }
      pen = p[2];
    }
  }
  return out;
}

/** The pixels a path fills, by the winding rule. */
function fill(d, W, H) {
  const mask = new Uint8Array(W * H);
  const rows = Array.from({ length: H }, () => []);
  for (const ring of rings(d))
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      const [y0, y1] = [ay, by].map((v) => v * FINE - 0.5);
      const [lo, hi] = y0 < y1 ? [y0, y1] : [y1, y0];
      for (
        let y = Math.max(0, Math.ceil(lo));
        y < Math.min(H, Math.ceil(hi));
        y++
      )
        rows[y].push([
          (ax + ((bx - ax) * (y - y0)) / (y1 - y0)) * FINE - 0.5,
          y0 < y1 ? 1 : -1,
        ]);
    });
  rows.forEach((row, y) => {
    row.sort((a, b) => a[0] - b[0]);
    let wind = 0;
    row.forEach(([x, w], i) => {
      wind += w;
      if (!wind || i === row.length - 1) return;
      const to = Math.min(W, Math.ceil(row[i + 1][0]));
      for (let k = Math.max(0, Math.ceil(x)); k < to; k++) mask[y * W + k] = 1;
    });
  });
  return mask;
}

/** Fewer points along a closed loop, none of them off by more than `off`. */
function simple(loop, off) {
  const keep = new Uint8Array(loop.length);
  const far = (a, b) => {
    const [p, q] = [loop[a], loop[b]];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let [worst, at] = [off, -1];
    for (let i = a + 1; i < b; i++) {
      const [dx, dy] = [loop[i][0] - p[0], loop[i][1] - p[1]];
      const d = L
        ? Math.abs(dx * (q[1] - p[1]) - dy * (q[0] - p[0])) / L
        : Math.hypot(dx, dy);
      if (d > worst) [worst, at] = [d, i];
    }
    if (at < 0) return;
    keep[at] = 1;
    far(a, at);
    far(at, b);
  };
  const half = loop.length >> 1;
  keep[0] = keep[half] = keep[loop.length - 1] = 1;
  far(0, half);
  far(half, loop.length - 1);
  return loop.filter((_, i) => keep[i]);
}

/** The outlines round a mask's pixels, in the view's units. */
function outline(mask, W, H) {
  const on = (x, y) =>
    x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  // Each edge between a pixel in and one out, walked with the inside on its right.
  const next = new Map();
  const edge = (a, b, c, d) => {
    const k = a * 65536 + b;
    next.set(k, [...(next.get(k) ?? []), [c, d]]);
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!on(x, y)) continue;
      if (!on(x, y - 1)) edge(x, y, x + 1, y);
      if (!on(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
      if (!on(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
      if (!on(x - 1, y)) edge(x, y + 1, x, y);
    }
  let d = "";
  while (next.size) {
    const [start] = next.keys();
    const loop = [];
    let k = start;
    let area = 0;
    while (next.has(k)) {
      const list = next.get(k);
      const to = list.pop();
      if (!list.length) next.delete(k);
      const from = [Math.floor(k / 65536), k % 65536];
      // The middle of each edge, so a slope is a slope and not a stair.
      loop.push([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]);
      area += from[0] * to[1] - to[0] * from[1];
      k = to[0] * 65536 + to[1];
    }
    if (Math.abs(area) / 2 < 3 * FINE * FINE) continue;
    loop.push(loop[0]);
    const pts = simple(loop, 0.8).slice(0, -1);
    let pen = pts[0].map((v) => Math.round((v / FINE) * 10));
    d += `M${pen[0] / 10} ${pen[1] / 10}`;
    for (const p of pts.slice(1)) {
      const at = p.map((v) => Math.round((v / FINE) * 10));
      const [dx, dy] = [at[0] - pen[0], at[1] - pen[1]];
      d += `l${dx / 10}${dy < 0 ? "" : " "}${dy / 10}`;
      pen = at;
    }
    d += "Z";
  }
  return d;
}

/** The side of the largest square inside a mask, and its middle. */
function square(mask, W, H) {
  let best = { side: 0 };
  let prev = new Uint16Array(W);
  for (let y = 0; y < H; y++) {
    const cur = new Uint16Array(W);
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      cur[x] = 1 + Math.min(prev[x], x && cur[x - 1], x && prev[x - 1]);
      if (cur[x] > best.side)
        best = { side: cur[x], at: [x + 1 - cur[x] / 2, y + 1 - cur[x] / 2] };
    }
    prev = cur;
  }
  return best;
}

/** Each part's visible region in a view drawn by `scene()`, and the thumb each one takes once some of them are given more room. */
export function regions(patches, width, height) {
  const [W, H] = [width, height].map((v) => Math.round(v * FINE));
  const zones = [];
  const ids = new Uint8Array(W * H);
  for (const { clip, bare, gap, items } of patches) {
    if (bare && !gap) continue;
    const inside = fill(clip, W, H);
    for (let i = 0; i < ids.length; i++) if (inside[i]) ids[i] = 0;
    for (const { zone = gap, d } of items) {
      if (!zone) continue;
      if (!zones.includes(zone)) zones.push(zone);
      const id = zones.indexOf(zone) + 1;
      const own = d === clip ? inside : fill(d, W, H);
      for (let i = 0; i < ids.length; i++) if (own[i] && inside[i]) ids[i] = id;
    }
  }
  const parts = {};
  zones.forEach((zone, z) => {
    const mask = ids.map((id) => (id === z + 1 ? 1 : 0));
    const d = outline(mask, W, H);
    if (!d) return;
    const { side, at } = square(mask, W, H);
    // Its edge straight above and below its roomiest place: where its name can point.
    const x = Math.round(at[0]);
    const edge = (step) => {
      let y = Math.round(at[1]);
      while (y > 0 && y < H && mask[y * W + x]) y += step;
      return [x, y].map((v) => Math.round(v / FINE));
    };
    parts[zone] = {
      d,
      side: side / FINE,
      middle: at.map((v) => v / FINE),
      top: edge(-1),
      foot: edge(1),
    };
  });
  /** What a finger gets of each part: its own region, then the boxes over them, in order. */
  const reach = (near, rooms) => {
    const taps = ids.map((id) => (near.includes(zones[id - 1]) ? id : 0));
    for (const [zone, [x, y, w, h]] of Object.entries(rooms))
      for (let r = Math.round(y * FINE); r < Math.round((y + h) * FINE); r++)
        for (let k = Math.round(x * FINE); k < Math.round((x + w) * FINE); k++)
          if (r >= 0 && r < H && k >= 0 && k < W)
            taps[r * W + k] = zones.indexOf(zone) + 1;
    return Object.fromEntries(
      near.map((zone) => {
        const id = zones.indexOf(zone) + 1;
        const mask = taps.map((t) => (t === id ? 1 : 0));
        return [zone, square(mask, W, H).side / FINE];
      }),
    );
  };
  return { parts, reach };
}

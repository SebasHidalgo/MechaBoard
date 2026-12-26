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

/** Each run of pixels a path fills, by the winding rule. */
function fill(d, W, H, run) {
  const rows = new Map();
  for (const ring of rings(d))
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      const [y0, y1] = [ay, by].map((v) => v * FINE - 0.5);
      const [lo, hi] = y0 < y1 ? [y0, y1] : [y1, y0];
      for (
        let y = Math.max(0, Math.ceil(lo));
        y < Math.min(H, Math.ceil(hi));
        y++
      ) {
        if (!rows.has(y)) rows.set(y, []);
        rows
          .get(y)
          .push([
            (ax + ((bx - ax) * (y - y0)) / (y1 - y0)) * FINE - 0.5,
            y0 < y1 ? 1 : -1,
          ]);
      }
    });
  for (const [y, row] of rows) {
    row.sort((a, b) => a[0] - b[0]);
    let wind = 0;
    row.forEach(([x, w], i) => {
      wind += w;
      if (!wind || i === row.length - 1) return;
      const to = Math.min(W, Math.ceil(row[i + 1][0]));
      run(y * W + Math.max(0, Math.ceil(x)), y * W + to);
    });
  }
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

/** The outlines round a part's pixels, in the view's units. */
function outline(ids, id, [x0, y0, x1, y1], W, H) {
  const on = (x, y) =>
    x >= 0 && y >= 0 && x < W && y < H && ids[y * W + x] === id;
  // Each edge between a pixel in and one out, walked with the inside on its right.
  const next = new Map();
  const edge = (a, b, c, d) => {
    const k = a * 65536 + b;
    next.set(k, [...(next.get(k) ?? []), [c, d]]);
  };
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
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
    const pts = simple(loop, 1.6).slice(0, -1);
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

/** The side of the largest square inside each part, its middle, and the box round the whole part. */
function squares(ids, W, H, count) {
  const best = Array.from({ length: count + 1 }, () => ({
    side: 0,
    box: [W, H, 0, 0],
  }));
  let prev = new Uint16Array(W);
  let cur = new Uint16Array(W);
  for (let y = 0; y < H; y++) {
    for (let x = 0, i = y * W; x < W; x++, i++) {
      const id = ids[i];
      if (!id) {
        cur[x] = 0;
        continue;
      }
      cur[x] =
        x &&
        y &&
        ids[i - 1] === id &&
        ids[i - W] === id &&
        ids[i - W - 1] === id
          ? 1 + Math.min(prev[x], cur[x - 1], prev[x - 1])
          : 1;
      const b = best[id];
      if (x < b.box[0]) b.box[0] = x;
      if (y < b.box[1]) b.box[1] = y;
      if (x > b.box[2]) b.box[2] = x;
      b.box[3] = y;
      if (cur[x] > b.side) {
        b.side = cur[x];
        b.at = [x + 1 - cur[x] / 2, y + 1 - cur[x] / 2];
      }
    }
    [prev, cur] = [cur, prev];
  }
  return best;
}

/** Each part's visible region in a view drawn by `scene()`, and the thumb each one takes once some of them are given more room. */
export function regions(patches, width, height) {
  const [W, H] = [width, height].map((v) => Math.round(v * FINE));
  const zones = [];
  const ids = new Uint8Array(W * H);
  // Which patch is over each pixel: a patch's items stay inside it.
  const over = new Uint16Array(W * H);
  patches.forEach(({ clip, bare, gap, items }, p) => {
    if (bare && !gap) return;
    fill(clip, W, H, (from, to) => {
      over.fill(p + 1, from, to);
      ids.fill(0, from, to);
    });
    for (const { zone = gap, d } of items) {
      if (!zone) continue;
      if (!zones.includes(zone)) zones.push(zone);
      const id = zones.indexOf(zone) + 1;
      fill(d, W, H, (from, to) => {
        for (let i = from; i < to; i++) if (over[i] === p + 1) ids[i] = id;
      });
    }
  });
  const parts = {};
  const room = squares(ids, W, H, zones.length);
  zones.forEach((zone, z) => {
    const { side, at, box } = room[z + 1];
    const d = side && outline(ids, z + 1, box, W, H);
    if (!d) return;
    // Its edge straight above and below its roomiest place: where its name can point.
    const x = Math.round(at[0]);
    const edge = (step) => {
      let y = Math.round(at[1]);
      while (y > 0 && y < H && ids[y * W + x] === z + 1) y += step;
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
  /** What a finger gets of each part: its own region, then the boxes over them, in order; and the parts whose number's place is not theirs. */
  const reach = (near, rooms, numbers) => {
    const taps = ids.slice();
    const far = [false, ...zones.map((zone) => !near.includes(zone))];
    for (let i = 0; i < taps.length; i++) if (far[taps[i]]) taps[i] = 0;
    for (const [zone, box] of Object.entries(rooms)) {
      const [x, y, w, h] = box.map((v) => Math.round(v * FINE));
      for (let r = y; r < y + h; r++)
        taps.fill(zones.indexOf(zone) + 1, r * W + x, r * W + x + w);
    }
    const got = squares(taps, W, H, zones.length);
    const thumbs = Object.fromEntries(
      near.map((zone) => [zone, got[zones.indexOf(zone) + 1].side / FINE]),
    );
    const at = ([x, y]) =>
      zones[taps[Math.round(y * FINE) * W + Math.round(x * FINE)] - 1];
    return {
      thumbs,
      missed: near.filter((zone, i) => at(numbers[i]) !== zone),
    };
  };
  return { parts, reach };
}

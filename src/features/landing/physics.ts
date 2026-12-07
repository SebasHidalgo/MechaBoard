// A small capsule solver: XPBD rigid bodies with small substeps, friction, restitution and sleeping.

export type Body = {
  x: number;
  y: number;
  a: number;
  px: number;
  py: number;
  pa: number;
  vx: number;
  vy: number;
  w: number;
  hl: number;
  r: number;
  im: number;
  ii: number;
  alive: boolean;
  asleep: boolean;
  still: number;
  ghost: boolean;
  heavy: boolean;
  touch: boolean;
  grounded: boolean;
};

// A column from above the stage down to y1: no top face, so nothing can rest on it (E2: bubbles slept on a top at y 0).
type Shelf = { x0: number; x1: number; y1: number };

type Rand = () => number;

// The copy column the noise cannot cover, from x0 to x1 and down to y1.
export function shelf(x0: number, x1: number, y1: number): Shelf {
  return { x0, x1, y1 };
}

// A bubble enters above the stage, left of the shelf, falling.
export function place(
  b: Body,
  w: number,
  h: number,
  width: number,
  over: Shelf | undefined,
  rand: Rand,
) {
  const half = w / 2 + 4;
  const right = over ? Math.max(half + 1, over.x0 - half) : width - half;
  b.x = half + rand() * Math.max(1, right - half);
  b.y = -h - rand() * 60;
  b.a = (rand() - 0.5) * 0.35;
  b.vx = (rand() - 0.5) * 120;
  b.vy = 260 + rand() * 200;
  b.w = rand() - 0.5;
  b.alive = true;
  b.ghost = false;
}

// The answer's sweep: the bubble stops colliding and flies off, away from the impact at x.
export function fling(world: World, b: Body, x: number, rand: Rand) {
  b.ghost = true;
  world.wake(b);
  const dir = Math.sign(b.x - x) || 1;
  b.vx += dir * (260 + rand() * 520);
  b.vy = -(320 + rand() * 560);
  b.w += (rand() - 0.5) * 12;
}

// A swept bubble is gone once it has left the stage.
export function gone(b: Body, width: number, height: number) {
  const half = b.hl + b.r;
  return (
    b.ghost &&
    (b.y - half > height + 40 || b.x < -2 * half || b.x > width + 2 * half)
  );
}

type Contact = {
  a: Body;
  b: Body | null;
  nx: number;
  ny: number;
  rax: number;
  ray: number;
  rbx: number;
  rby: number;
  pen: number;
  vn0: number;
  lambda: number;
  ax: number;
  ay: number;
  aa: number;
  bx: number;
  by: number;
  ba: number;
};

const G = 2600;
const MU_S = 0.7;
const MU_D = 0.45;
const SLEEP_V = 18;
const SLEEP_W = 0.3;
const SLEEP_TIME = 0.3;
const WAKE_VN = 90;
const MAX_V = 2600;
const UPRIGHT = 0.35;
const RIGHTING = 60;
const MAX_PUSH = 2;

export function makeBody(w: number, h: number, density = 1): Body {
  const r = h / 2;
  const hl = Math.max(0, (w - h) / 2);
  const m = density * (4 * hl * r + Math.PI * r * r) * 0.001;
  const inertia = ((m * (w * w + h * h)) / 12) * 4.5;
  return {
    x: 0,
    y: 0,
    a: 0,
    px: 0,
    py: 0,
    pa: 0,
    vx: 0,
    vy: 0,
    w: 0,
    hl,
    r,
    im: 1 / m,
    ii: 1 / inertia,
    alive: false,
    asleep: false,
    still: 0,
    ghost: false,
    heavy: density > 1,
    touch: false,
    grounded: false,
  };
}

const imOf = (b: Body | null) => (!b || b.asleep ? 0 : b.im);
const iiOf = (b: Body | null) => (!b || b.asleep ? 0 : b.ii);

// Scratch outputs, so the hot path allocates nothing.
let vnOut = 0;
let vtx = 0;
let vty = 0;
let cax = 0;
let cay = 0;
let cbx = 0;
let cby = 0;

export class World {
  bodies: Body[] = [];
  shelves: Shelf[] = [];
  width = 0;
  floor = 0;
  onImpact: ((b: Body) => void) | null = null;
  quiet = 0;
  // The body a pointer holds: it never sleeps in the hand (E3).
  held: Body | null = null;
  private live: Body[] = [];
  private pool: Contact[] = [];
  private n = 0;
  private ticks = 0;
  private stack: Body[] = [];

  wake(b: Body) {
    b.asleep = false;
    b.still = 0;
  }

  // Spawns and touches reset the clock; a long quiet lets nearly still, supported bodies sleep.
  disturb() {
    this.quiet = 0;
  }

  awake() {
    for (const b of this.bodies) if (b.alive && !b.asleep) return true;
    return false;
  }

  step(h: number) {
    const live = this.live;
    live.length = 0;
    for (const b of this.bodies) if (b.alive) live.push(b);
    if (this.held?.asleep) this.wake(this.held);
    for (const b of live) {
      b.touch = false;
      if (b.asleep) continue;
      b.vy += G * h;
      const s = Math.hypot(b.vx, b.vy);
      if (s > MAX_V) {
        b.vx *= MAX_V / s;
        b.vy *= MAX_V / s;
      }
      if (!b.ghost && s < 400 && this.quiet < 2) {
        const a = Math.atan2(Math.sin(b.a), Math.cos(b.a));
        if (Math.abs(a) > UPRIGHT) b.w -= Math.sign(a) * RIGHTING * h;
      }
      b.px = b.x;
      b.py = b.y;
      b.pa = b.a;
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.a += b.w * h;
    }
    this.n = 0;
    this.collide(live);
    const pool = this.pool;
    for (let i = 0; i < this.n; i++) project(pool[i]);
    for (const b of live) {
      if (b.asleep) continue;
      b.vx = ((b.x - b.px) / h) * 0.999;
      b.vy = ((b.y - b.py) / h) * 0.999;
      b.w = ((b.a - b.pa) / h) * 0.99;
    }
    for (let i = 0; i < this.n; i++) velocities(pool[i], h);
    this.quiet += h;
    const k = this.quiet > 1.2 ? 4 : 1;
    for (const b of live) {
      if (b.asleep || b.ghost || b === this.held) continue;
      const slow =
        Math.hypot(b.vx, b.vy) < SLEEP_V * k && Math.abs(b.w) < SLEEP_W * k;
      if ((slow && b.touch) || this.quiet > 8) {
        b.still += h;
        if (b.still > SLEEP_TIME) {
          b.asleep = true;
          b.vx = b.vy = b.w = 0;
        }
      } else b.still = 0;
    }
    if (++this.ticks % 6 === 0) this.ground(live);
  }

  // Every sleeper reaches the floor through bodies that touch; one whose support moved off wakes and falls (E2).
  private ground(live: Body[]) {
    let sleepers = false;
    for (const b of live) sleepers ||= b.asleep;
    if (!sleepers) return;
    const stack = this.stack;
    stack.length = 0;
    for (const b of live) {
      b.grounded =
        !b.ghost &&
        b.y + Math.abs(Math.sin(b.a)) * b.hl + b.r >= this.floor - 2;
      if (b.grounded) stack.push(b);
    }
    while (stack.length) {
      const s = stack.pop()!;
      for (const o of live)
        if (!o.grounded && !o.ghost && near(s, o)) {
          o.grounded = true;
          stack.push(o);
        }
    }
    for (const b of live)
      if (b.asleep && !b.grounded) {
        this.wake(b);
        this.disturb();
      }
  }

  private add(
    a: Body,
    b: Body | null,
    nx: number,
    ny: number,
    rax: number,
    ray: number,
    rbx: number,
    rby: number,
    pen: number,
  ) {
    let c = this.pool[this.n];
    if (!c) {
      c = {
        a,
        b,
        nx,
        ny,
        rax,
        ray,
        rbx,
        rby,
        pen,
        vn0: 0,
        lambda: 0,
        ax: 0,
        ay: 0,
        aa: 0,
        bx: 0,
        by: 0,
        ba: 0,
      };
      this.pool.push(c);
    }
    this.n++;
    c.a = a;
    c.b = b;
    c.nx = nx;
    c.ny = ny;
    c.rax = rax;
    c.ray = ray;
    c.rbx = rbx;
    c.rby = rby;
    c.pen = pen;
    c.lambda = 0;
    c.ax = a.x;
    c.ay = a.y;
    c.aa = a.a;
    c.bx = b ? b.x : 0;
    c.by = b ? b.y : 0;
    c.ba = b ? b.a : 0;
    relV(c);
    c.vn0 = vnOut;
    a.touch = true;
    if (b) b.touch = true;
    return c;
  }

  private collide(live: Body[]) {
    for (let i = 0; i < live.length; i++) {
      const A = live[i];
      if (A.ghost) continue;
      this.walls(A);
      for (let j = i + 1; j < live.length; j++) {
        const B = live[j];
        if (B.ghost || (A.asleep && B.asleep)) continue;
        const reach = A.hl + A.r + B.hl + B.r;
        if (Math.abs(A.x - B.x) > reach || Math.abs(A.y - B.y) > reach)
          continue;
        this.pair(A, B);
      }
    }
  }

  private point(b: Body, ox: number, oy: number) {
    const ex = b.x + ox;
    const ey = b.y + oy;
    if (ey + b.r > this.floor) {
      const c = this.add(
        b,
        null,
        0,
        1,
        ox,
        oy + b.r,
        0,
        0,
        ey + b.r - this.floor,
      );
      if (b.heavy && this.onImpact && c.vn0 < -200) this.onImpact(b);
    }
    if (ex - b.r < 0) this.add(b, null, -1, 0, ox - b.r, oy, 0, 0, b.r - ex);
    if (ex + b.r > this.width)
      this.add(b, null, 1, 0, ox + b.r, oy, 0, 0, ex + b.r - this.width);
    // The heavy answer falls through the copy column's shelf: it has to reach the pile.
    if (b.heavy) return;
    for (const box of this.shelves) {
      const qx = Math.min(Math.max(ex, box.x0), box.x1);
      const qy = Math.min(ey, box.y1);
      let dx = qx - ex;
      let dy = qy - ey;
      let d = Math.hypot(dx, dy);
      if (d >= b.r) continue;
      // Inside it (dragged in): out by the nearest side or the foot, never toward a wall it reaches.
      if (d < 1e-6) {
        const left = ex - box.x0;
        const right = box.x1 < this.width ? box.x1 - ex : Infinity;
        const down = box.y1 - ey;
        const m = Math.min(left, right, down);
        dx = m === down ? 0 : m === left ? -1 : 1;
        dy = m === down ? 1 : 0;
        d = -m;
        this.add(
          b,
          null,
          -dx,
          -dy,
          ox - dx * b.r,
          oy - dy * b.r,
          0,
          0,
          b.r - d,
        );
        continue;
      }
      this.add(
        b,
        null,
        dx / d,
        dy / d,
        ox + (dx / d) * b.r,
        oy + (dy / d) * b.r,
        0,
        0,
        b.r - d,
      );
    }
  }

  private walls(b: Body) {
    if (b.asleep) return;
    const cx = Math.cos(b.a) * b.hl;
    const cy = Math.sin(b.a) * b.hl;
    if (b.hl > 0.5) {
      this.point(b, -cx, -cy);
      this.point(b, cx, cy);
    } else this.point(b, 0, 0);
  }

  private pair(A: Body, B: Body) {
    const ux = Math.cos(A.a);
    const uy = Math.sin(A.a);
    const vx = Math.cos(B.a);
    const vy = Math.sin(B.a);
    const ax = ux * A.hl;
    const ay = uy * A.hl;
    const bx = vx * B.hl;
    const by = vy * B.hl;
    const rr = A.r + B.r;
    const heavy = A.heavy || B.heavy;
    // Near-parallel pills rest on two points at the ends of their overlap, so they don't see-saw.
    if (A.hl > 0.5 && B.hl > 0.5 && Math.abs(ux * vy - uy * vx) < 0.2) {
      let made = 0;
      made += this.endTo(
        A,
        B,
        A.x - ax,
        A.y - ay,
        B.x - bx,
        B.y - by,
        B.x + bx,
        B.y + by,
        rr,
        false,
      );
      made += this.endTo(
        A,
        B,
        A.x + ax,
        A.y + ay,
        B.x - bx,
        B.y - by,
        B.x + bx,
        B.y + by,
        rr,
        false,
      );
      if (made < 2)
        made += this.endTo(
          A,
          B,
          B.x - bx,
          B.y - by,
          A.x - ax,
          A.y - ay,
          A.x + ax,
          A.y + ay,
          rr,
          true,
        );
      if (made < 2)
        made += this.endTo(
          A,
          B,
          B.x + bx,
          B.y + by,
          A.x - ax,
          A.y - ay,
          A.x + ax,
          A.y + ay,
          rr,
          true,
        );
      if (made && heavy && this.onImpact) this.onImpact(A.heavy ? A : B);
      if (made) return;
    }
    closest(
      A.x - ax,
      A.y - ay,
      A.x + ax,
      A.y + ay,
      B.x - bx,
      B.y - by,
      B.x + bx,
      B.y + by,
    );
    if (this.contact(A, B, cax, cay, cbx, cby, rr) && heavy && this.onImpact)
      this.onImpact(A.heavy ? A : B);
  }

  // One endpoint against the other pill's segment; flip says the endpoint belongs to B.
  private endTo(
    A: Body,
    B: Body,
    px: number,
    py: number,
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    rr: number,
    flip: boolean,
  ) {
    const dx = tx - sx;
    const dy = ty - sy;
    const len = dx * dx + dy * dy;
    const t = len > 1e-6 ? clamp(((px - sx) * dx + (py - sy) * dy) / len) : 0;
    const qx = sx + dx * t;
    const qy = sy + dy * t;
    return flip
      ? this.contact(A, B, qx, qy, px, py, rr)
      : this.contact(A, B, px, py, qx, qy, rr);
  }

  private contact(
    A: Body,
    B: Body,
    pax: number,
    pay: number,
    pbx: number,
    pby: number,
    rr: number,
  ) {
    let nx = pbx - pax;
    let ny = pby - pay;
    const d = Math.hypot(nx, ny);
    if (d >= rr) return 0;
    if (d < 1e-6) {
      nx = 0;
      ny = 1;
    } else {
      nx /= d;
      ny /= d;
    }
    const c = this.add(
      A,
      B,
      nx,
      ny,
      pax + nx * A.r - A.x,
      pay + ny * A.r - A.y,
      pbx - nx * B.r - B.x,
      pby - ny * B.r - B.y,
      rr - d,
    );
    if (A.asleep && c.vn0 < -WAKE_VN) this.wake(A);
    if (B.asleep && c.vn0 < -WAKE_VN) this.wake(B);
    return 1;
  }
}

// Relative velocity of B's contact point against A's: normal in vnOut, tangent in vtx/vty.
function relV(c: Contact) {
  const { a, b, nx, ny, rax, ray, rbx, rby } = c;
  let vx = -(a.vx - a.w * ray);
  let vy = -(a.vy + a.w * rax);
  if (b) {
    vx += b.vx - b.w * rby;
    vy += b.vy + b.w * rbx;
  }
  vnOut = vx * nx + vy * ny;
  vtx = vx - nx * vnOut;
  vty = vy - ny * vnOut;
}

function push(c: Contact, dx: number, dy: number, mag: number) {
  const { a, b, rax, ray, rbx, rby } = c;
  const ima = imOf(a);
  const iia = iiOf(a);
  const imb = imOf(b);
  const iib = iiOf(b);
  const ca = rax * dy - ray * dx;
  const cb = rbx * dy - rby * dx;
  const wsum = ima + iia * ca * ca + imb + iib * cb * cb;
  if (wsum === 0) return 0;
  const l = mag / wsum;
  a.x -= dx * l * ima;
  a.y -= dy * l * ima;
  a.a -= iia * ca * l;
  if (b) {
    b.x += dx * l * imb;
    b.y += dy * l * imb;
    b.a += iib * cb * l;
  }
  return l;
}

function project(c: Contact) {
  const { a, b, nx, ny } = c;
  // Penetration now, after earlier contacts this substep moved either body.
  let mx = -(a.x - c.ax - (a.a - c.aa) * c.ray);
  let my = -(a.y - c.ay + (a.a - c.aa) * c.rax);
  if (b) {
    mx += b.x - c.bx - (b.a - c.ba) * c.rby;
    my += b.y - c.by + (b.a - c.ba) * c.rbx;
  }
  const pen = c.pen - (mx * nx + my * ny);
  if (pen <= 0) return;
  // Deep overlaps resolve over a few substeps, so nothing is fired out of the pile.
  c.lambda = push(c, nx, ny, Math.min(pen, MAX_PUSH));
  // Static friction: undo the contact points' sliding during this substep when it is small enough.
  const dax = a.x - a.px - (a.a - a.pa) * c.ray;
  const day = a.y - a.py + (a.a - a.pa) * c.rax;
  let dbx = 0;
  let dby = 0;
  if (b) {
    dbx = b.x - b.px - (b.a - b.pa) * c.rby;
    dby = b.y - b.py + (b.a - b.pa) * c.rbx;
  }
  const dx = dbx - dax;
  const dy = dby - day;
  const dn = dx * nx + dy * ny;
  const tx = dx - nx * dn;
  const ty = dy - ny * dn;
  const t = Math.hypot(tx, ty);
  if (t < 1e-6) return;
  const ima = imOf(a) + iiOf(a) * (c.rax * (ty / t) - c.ray * (tx / t)) ** 2;
  const imb = imOf(b) + iiOf(b) * (c.rbx * (ty / t) - c.rby * (tx / t)) ** 2;
  if (ima + imb === 0) return;
  if (t / (ima + imb) < MU_S * c.lambda) push(c, tx / t, ty / t, -t);
}

function velocities(c: Contact, h: number) {
  relV(c);
  const vn = vnOut;
  const t = Math.hypot(vtx, vty);
  if (t > 1e-6) {
    const cut = Math.min((MU_D * c.lambda) / h, t);
    impulse(c, vtx / t, vty / t, -cut);
  }
  const e = c.a.heavy || c.b?.heavy ? 0.1 : 0.25;
  const target = c.vn0 < -140 ? -e * c.vn0 : 0;
  if (vn < target) impulse(c, c.nx, c.ny, target - vn);
}

function impulse(c: Contact, dx: number, dy: number, dv: number) {
  const { a, b, rax, ray, rbx, rby } = c;
  const ima = imOf(a);
  const iia = iiOf(a);
  const imb = imOf(b);
  const iib = iiOf(b);
  const ca = rax * dy - ray * dx;
  const cb = rbx * dy - rby * dx;
  const wsum = ima + iia * ca * ca + imb + iib * cb * cb;
  if (wsum === 0) return;
  const p = dv / wsum;
  a.vx -= dx * p * ima;
  a.vy -= dy * p * ima;
  a.w -= iia * ca * p;
  if (b) {
    b.vx += dx * p * imb;
    b.vy += dy * p * imb;
    b.w += iib * cb * p;
  }
}

// Closest points between segments p1-q1 and p2-q2, into cax..cby (Ericson, Real-Time Collision Detection 5.1.9).
function closest(
  p1x: number,
  p1y: number,
  q1x: number,
  q1y: number,
  p2x: number,
  p2y: number,
  q2x: number,
  q2y: number,
) {
  const d1x = q1x - p1x;
  const d1y = q1y - p1y;
  const d2x = q2x - p2x;
  const d2y = q2y - p2y;
  const rx = p1x - p2x;
  const ry = p1y - p2y;
  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;
  let s = 0;
  let t = 0;
  if (a <= 1e-6 && e <= 1e-6) {
    s = t = 0;
  } else if (a <= 1e-6) t = clamp(f / e);
  else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-6) s = clamp(-c / a);
    else {
      const b = d1x * d2x + d1y * d2y;
      const den = a * e - b * b;
      s = den > 1e-6 ? clamp((b * f - c * e) / den) : 0.5;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a);
      }
    }
  }
  cax = p1x + d1x * s;
  cay = p1y + d1y * s;
  cbx = p2x + d2x * t;
  cby = p2y + d2y * t;
}

// Two capsules within 2 px of each other.
function near(s: Body, o: Body) {
  const reach = s.hl + s.r + o.hl + o.r + 2;
  if (Math.abs(o.x - s.x) > reach || Math.abs(o.y - s.y) > reach) return false;
  const sx = Math.cos(s.a) * s.hl;
  const sy = Math.sin(s.a) * s.hl;
  const ox = Math.cos(o.a) * o.hl;
  const oy = Math.sin(o.a) * o.hl;
  closest(
    s.x - sx,
    s.y - sy,
    s.x + sx,
    s.y + sy,
    o.x - ox,
    o.y - oy,
    o.x + ox,
    o.y + oy,
  );
  return Math.hypot(cbx - cax, cby - cay) <= s.r + o.r + 2;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Drag joint: pulls the grabbed point toward the pointer, so throws keep their speed.
export function pull(b: Body, lx: number, ly: number, tx: number, ty: number) {
  const c = Math.cos(b.a);
  const s = Math.sin(b.a);
  const rx = lx * c - ly * s;
  const ry = lx * s + ly * c;
  const vpx = b.vx - b.w * ry;
  const vpy = b.vy + b.w * rx;
  const dvx = (tx - (b.x + rx)) * 20 - vpx;
  const dvy = (ty - (b.y + ry)) * 20 - vpy;
  const k = 1 / (b.im + b.ii * (rx * rx + ry * ry));
  const jx = dvx * k * 0.2;
  const jy = dvy * k * 0.2;
  b.vx += jx * b.im;
  b.vy += jy * b.im;
  b.w += b.ii * (rx * jy - ry * jx);
  b.w *= 0.97;
}

// A tap: an upward kick at the touched point.
export function bump(b: Body, px: number, py: number) {
  const rx = px - b.x;
  const ry = py - b.y;
  const jx = -Math.sign(rx || 1) * 0.25;
  const jy = -1;
  const k = 620 / b.im;
  b.vx += jx * k * b.im;
  b.vy += jy * k * b.im;
  b.w += b.ii * k * (rx * jy - ry * jx) * 0.3;
}

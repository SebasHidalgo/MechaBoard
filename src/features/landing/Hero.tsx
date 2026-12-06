"use client";

import { Checks, PhoneX } from "@phosphor-icons/react/dist/ssr";
import { useEffect, useRef, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/ui/wordmark";
import { brand } from "@/lib/brand";
import { bubbles, PHONE_COUNT } from "./bubbles";
import { CTA, LINE } from "./copy";
import { bump, makeBody, pull, World, type Body } from "./physics";
import { cn } from "@/lib/utils";

const STEP = 1 / 600;
const DESK_COUNT = 32;
// Track progress where each act starts, and where scrolling back undoes it.
const ANSWER = 0.15;
const UNANSWER = 0.06;
const PRODUCT = 0.45;
const UNPRODUCT = 0.38;

type Drag = {
  b: Body;
  id: number;
  lx: number;
  ly: number;
  tx: number;
  ty: number;
};

// Three acts on one sticky stage: the noise piles up, the answer sweeps it, the board shows where it came from (docs/design-system.md, "Landing").
export function Hero({ board }: { board: React.ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pile = useRef<HTMLDivElement>(null);
  const calm = useRef<HTMLDivElement>(null);
  const actRef = useRef<HTMLDivElement>(null);
  const headline = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;
    const sec = section.current!;
    const st = stage.current!;
    const box = pile.current!;
    const disc = calm.current!;
    const act = actRef.current!;
    const h1 = headline.current!;
    let cancelled = false;
    let cleanup = () => {};
    // The hero's height changes what follows: a reader already below stays put where the browser has no scroll anchoring.
    const keepBelow = (change: () => void) => {
      const below = sec.nextElementSibling;
      const read = () => below?.getBoundingClientRect().top ?? 0;
      const past = sec.getBoundingClientRect().bottom <= 0;
      const was = read();
      change();
      if (past) scrollBy({ top: read() - was, behavior: "instant" });
    };
    // Reduced motion turned on mid-visit: the physics stops and the still poster returns.
    const still = () => {
      if (!reduce.matches || cancelled) return;
      cancelled = true;
      cleanup();
      keepBelow(() => {
        sec.classList.remove("is-live");
        sec.dataset.act = "3";
        for (const el of box.querySelectorAll<HTMLElement>(".bub")) {
          el.style.transform = "";
          el.style.visibility = "";
        }
        for (const p of ["width", "height", "left", "top"] as const)
          disc.style[p] = "";
        st.style.removeProperty("--board-top");
      });
    };
    reduce.addEventListener("change", still);

    document.fonts.ready.then(() => {
      if (cancelled) return;
      keepBelow(() => sec.classList.add("is-live"));
      const world = new World();
      let W = 0;
      let H = 0;
      let phone = false;
      const qEls = Array.from(box.querySelectorAll<HTMLElement>(".bub--q"));
      const aEl = box.querySelector<HTMLElement>(".bub--answer")!;
      let qBodies: Body[] = [];
      let aBody: Body;
      const els = new Map<Body, HTMLElement>();
      const size = new Map<Body, [number, number]>();
      let queue: number[] = [];
      let nextSpawn = 0;
      let mode: "noise" | "dropping" | "answer" = "noise";
      let raf = 0;
      let last = 0;
      let acc = 0;
      let visible = true;
      let drag: Drag | null = null;

      const measure = () => {
        W = st.clientWidth;
        H = st.clientHeight;
        phone = W < 720;
        world.width = W;
        world.floor = H - (phone ? 14 : 24);
        world.boxes = [];
        const s = st.getBoundingClientRect();
        // Act three's board rises to just under the question and the action, never over them.
        const under = Math.max(
          h1.getBoundingClientRect().bottom,
          act.getBoundingClientRect().bottom,
        );
        st.style.setProperty(
          "--board-top",
          `${Math.round(under - s.top + 16)}px`,
        );
        // On desktop the line and the action are a shelf the noise cannot cover.
        if (!phone) {
          let x0 = Infinity;
          let y1 = -Infinity;
          let x1 = -Infinity;
          for (const el of Array.from(act.children)) {
            const r = el.getBoundingClientRect();
            x0 = Math.min(x0, r.left - s.left - 8);
            x1 = Math.max(x1, r.right - s.left + 8);
            y1 = Math.max(y1, r.bottom - s.top + 8);
          }
          if (x1 > x0 && y1 > 0) world.boxes.push({ x0, y0: 0, x1, y1 });
        }
      };

      const build = () => {
        measure();
        const count = phone ? PHONE_COUNT : Math.min(DESK_COUNT, qEls.length);
        world.bodies = [];
        els.clear();
        qBodies = qEls.slice(0, count).map((el) => {
          const b = makeBody(el.offsetWidth, el.offsetHeight);
          els.set(b, el);
          size.set(b, [el.offsetWidth, el.offsetHeight]);
          world.bodies.push(b);
          el.style.visibility = "hidden";
          return b;
        });
        qEls.slice(count).forEach((el) => (el.style.visibility = "hidden"));
        aBody = makeBody(aEl.offsetWidth, aEl.offsetHeight, 9);
        els.set(aBody, aEl);
        size.set(aBody, [aEl.offsetWidth, aEl.offsetHeight]);
        world.bodies.push(aBody);
      };

      const render = (b: Body) => {
        const el = els.get(b)!;
        const [w, h] = size.get(b)!;
        el.style.transform = `translate3d(${(b.x - w / 2).toFixed(1)}px,${(b.y - h / 2).toFixed(1)}px,0) rotate(${b.a.toFixed(3)}rad)`;
      };

      const hide = (b: Body) => {
        b.alive = false;
        els.get(b)!.style.visibility = "hidden";
      };

      const spawn = (i: number) => {
        const b = qBodies[i];
        const [w, h] = size.get(b)!;
        const half = w / 2 + 4;
        const shelf = world.boxes[0];
        const right = shelf ? Math.max(half + 1, shelf.x0 - half) : W - half;
        b.x = half + Math.random() * Math.max(1, right - half);
        b.y = -h - Math.random() * 60;
        b.a = (Math.random() - 0.5) * 0.35;
        b.vx = (Math.random() - 0.5) * 120;
        b.vy = 260 + Math.random() * 200;
        b.w = Math.random() - 0.5;
        b.alive = true;
        b.ghost = false;
        world.wake(b);
        world.disturb();
        render(b);
        els.get(b)!.style.visibility = "visible";
      };

      const setAct = (n: 1 | 2 | 3) => {
        if (sec.dataset.act !== String(n)) sec.dataset.act = String(n);
      };

      const scatter = (ix: number, iy: number) => {
        mode = "answer";
        queue = [];
        world.disturb();
        drag = null;
        box.classList.remove("is-grabbing");
        for (const b of qBodies) {
          if (!b.alive) continue;
          b.ghost = true;
          world.wake(b);
          const dir = Math.sign(b.x - ix) || 1;
          b.vx += dir * (260 + Math.random() * 520);
          b.vy = -(320 + Math.random() * 560);
          b.w += (Math.random() - 0.5) * 12;
        }
        const r = Math.hypot(W, H) * 1.05;
        disc.style.width = disc.style.height = `${2 * r}px`;
        disc.style.left = `${ix - r}px`;
        disc.style.top = `${iy - r}px`;
        setAct(progress() > PRODUCT ? 3 : 2);
      };

      world.onImpact = (b) => {
        if (mode !== "dropping" || b !== aBody) return;
        scatter(b.x, b.y + b.r);
      };

      const dropAnswer = (instant: boolean) => {
        const [w, h] = size.get(aBody)!;
        aBody.ghost = false;
        aBody.alive = true;
        world.wake(aBody);
        world.disturb();
        aBody.x = phone ? W / 2 : Math.min(W - w / 2 - 40, W * 0.72);
        aBody.a = phone ? -0.05 : -0.04;
        aBody.vx = 0;
        aBody.w = 0.25;
        aEl.style.visibility = "visible";
        if (instant) {
          aBody.y = world.floor - h / 2;
          aBody.a = -0.02;
          aBody.vy = aBody.w = 0;
          aBody.asleep = true;
          qBodies.forEach(hide);
          scatter(aBody.x, world.floor);
          render(aBody);
          return;
        }
        mode = "dropping";
        aBody.y = -h;
        aBody.vy = 1100;
        kick();
      };

      // Back above the first threshold: the answer falls away and the noise comes back.
      const bringNoise = () => {
        const wasDropping = mode === "dropping";
        mode = "noise";
        setAct(1);
        aBody.ghost = true;
        world.wake(aBody);
        world.disturb();
        aBody.vy = 200;
        if (!wasDropping) {
          queue = [];
          qBodies.forEach((b, i) => !b.alive && queue.push(i));
        }
        nextSpawn = 0;
        kick();
      };

      const frame = (t: number) => {
        raf = 0;
        if (scrolled) {
          scrolled = false;
          settle();
        }
        const dt = last ? Math.min((t - last) / 1000, 1 / 15) : STEP;
        last = t;
        if (queue.length && t >= nextSpawn) {
          spawn(queue.shift()!);
          nextSpawn = t + (phone ? 85 : 60);
        }
        acc += dt;
        let n = 0;
        while (acc >= STEP && n < 24) {
          if (drag) {
            pull(drag.b, drag.lx, drag.ly, drag.tx, drag.ty);
            world.disturb();
          }
          world.step(STEP);
          acc -= STEP;
          n++;
        }
        if (n === 24) acc = 0;
        for (const b of world.bodies) {
          if (!b.alive || b.asleep) continue;
          render(b);
          const [w] = size.get(b)!;
          if (b.ghost && (b.y - w / 2 > H + 40 || b.x < -w || b.x > W + w)) {
            hide(b);
            if (mode === "noise" && b !== aBody) queue.push(qBodies.indexOf(b));
          }
        }
        // One chain only: a kick during this frame may already have asked for the next.
        if (visible && (queue.length || drag || world.awake()))
          raf ||= requestAnimationFrame(frame);
        else if (!raf) last = 0;
      };

      const kick = () => {
        if (!raf && visible) {
          last = 0;
          raf = requestAnimationFrame(frame);
        }
      };

      const wakeAll = () => {
        world.disturb();
        world.bodies.forEach((b) => b.alive && world.wake(b));
      };

      // The track is read on resize only, so scrolling never forces a layout.
      let top = 0;
      let span = 0;
      const track = () => {
        top = sec.getBoundingClientRect().top + scrollY;
        span = sec.offsetHeight - innerHeight;
      };
      const progress = () =>
        span > 0 ? Math.min(1, Math.max(0, (scrollY - top) / span)) : 0;

      const settle = () => {
        const p = progress();
        if (mode === "noise" && p > ANSWER) dropAnswer(!visible || p > PRODUCT);
        else if (mode !== "noise" && p < UNANSWER) bringNoise();
        if (mode === "answer") {
          if (p > PRODUCT) setAct(3);
          else if (p < UNPRODUCT) setAct(2);
        }
      };

      // Scroll is read at the top of the next frame, before any write, so it never forces a layout.
      let scrolled = false;
      const onScroll = () => {
        if (!visible) return settle();
        scrolled = true;
        kick();
      };

      const local = (e: PointerEvent) => {
        const r = st.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
      };

      const bodyOf = (target: EventTarget | null) => {
        const el = (target as HTMLElement | null)?.closest<HTMLElement>(".bub");
        if (!el) return null;
        for (const [b, e] of els) if (e === el && b.alive) return b;
        return null;
      };

      let tap: { b: Body; x: number; y: number; t: number } | null = null;
      const onDown = (e: PointerEvent) => {
        const b = bodyOf(e.target);
        if (!b) return;
        const [px, py] = local(e);
        if (e.pointerType === "touch") {
          tap = { b, x: e.clientX, y: e.clientY, t: performance.now() };
          return;
        }
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const dx = px - b.x;
        const dy = py - b.y;
        const c = Math.cos(-b.a);
        const s = Math.sin(-b.a);
        drag = {
          b,
          id: e.pointerId,
          lx: dx * c - dy * s,
          ly: dx * s + dy * c,
          tx: px,
          ty: py,
        };
        box.classList.add("is-grabbing");
        wakeAll();
        kick();
      };
      const onMove = (e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return;
        [drag.tx, drag.ty] = local(e);
      };
      const onUp = (e: PointerEvent) => {
        if (drag && e.pointerId === drag.id) {
          drag = null;
          box.classList.remove("is-grabbing");
          kick();
          return;
        }
        if (!tap || e.pointerType !== "touch" || e.type === "pointercancel") {
          tap = null;
          return;
        }
        const moved = Math.hypot(e.clientX - tap.x, e.clientY - tap.y);
        if (moved < 10 && performance.now() - tap.t < 450) {
          const [px, py] = local(e);
          wakeAll();
          bump(tap.b, px, py);
          kick();
        }
        tap = null;
      };

      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) kick();
      });

      let lastW = 0;
      const onResize = () => {
        track();
        const w = st.clientWidth;
        if (Math.abs(w - lastW) < 2) return;
        lastW = w;
        const wasPhone = phone;
        measure();
        if (wasPhone !== phone) {
          build();
          if (mode === "noise") bringNoise();
          else dropAnswer(true);
          return;
        }
        for (const b of world.bodies) {
          if (!b.alive) continue;
          b.x = Math.min(Math.max(b.x, b.hl + b.r), W - b.hl - b.r);
          b.y = Math.min(b.y, world.floor - b.r);
          world.wake(b);
        }
        world.disturb();
        kick();
      };

      build();
      lastW = W;
      track();
      setAct(1);
      if (progress() > ANSWER) dropAnswer(true);
      else {
        queue = qBodies.map((_, i) => i);
        kick();
      }

      io.observe(sec);
      addEventListener("scroll", onScroll, { passive: true });
      addEventListener("resize", onResize);
      box.addEventListener("pointerdown", onDown);
      box.addEventListener("pointermove", onMove);
      box.addEventListener("pointerup", onUp);
      box.addEventListener("pointercancel", onUp);
      cleanup = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        removeEventListener("scroll", onScroll);
        removeEventListener("resize", onResize);
        box.removeEventListener("pointerdown", onDown);
        box.removeEventListener("pointermove", onMove);
        box.removeEventListener("pointerup", onUp);
        box.removeEventListener("pointercancel", onUp);
      };
    });

    return () => {
      cancelled = true;
      reduce.removeEventListener("change", still);
      cleanup();
    };
  }, []);

  return (
    <section
      ref={section}
      className="hero"
      data-act="3"
      aria-labelledby="hero-title"
    >
      <div ref={stage} className="hero-stage">
        <div ref={calm} className="hero-calm" aria-hidden="true" />
        <div className="hero-poster">
          <header className="top">
            <Wordmark className="top-brand" />
            <nav className="top-nav" aria-label="Principal">
              <a href="#producto" className="navlink max-md:hidden">
                Producto
              </a>
              <a href="#precios" className="navlink max-md:hidden">
                Precios
              </a>
              {/* For shops already in: a plain link, it leaves the landing. */}
              <a href="/entrar" className="navlink">
                Entrar
              </a>
              <Button asChild variant="ink" size="sm" className="max-md:hidden">
                <a href="#demo">{CTA}</a>
              </Button>
            </nav>
          </header>
          <p className="kicker">Para talleres mecánicos, pequeños y grandes</p>
          <h1 id="hero-title" ref={headline} className="q">
            <span>¿Ya está</span> <span>mi carro?</span>
          </h1>
          <div ref={actRef} className="hero-act">
            <p className="hero-line">{LINE}</p>
            <Button asChild variant="ink" size="lg">
              <a href="#demo">{CTA}</a>
            </Button>
          </div>
          <p className="hero-tag">{brand.tagline}</p>
          <div ref={pile} className="pile" aria-hidden="true">
            {bubbles.map((b, i) => (
              <div
                key={i}
                className={cn(
                  "bub bub--q",
                  b.call ? "bub--call" : "bub--msg",
                  b.p && "has-p",
                  b.d && "has-d",
                )}
                style={
                  {
                    "--px": b.p ? `${b.p[0]}%` : undefined,
                    "--prow": b.p?.[1],
                    "--prot": b.p ? `${b.p[2]}deg` : undefined,
                    "--dx": b.d ? `${b.d[0]}%` : undefined,
                    "--drow": b.d?.[1],
                    "--drot": b.d ? `${b.d[2]}deg` : undefined,
                  } as CSSProperties
                }
              >
                {b.call && <PhoneX weight="fill" className="bub-icon" />}
                {b.text}
              </div>
            ))}
            <div className="bub bub--answer">
              Ya está.
              <Checks weight="bold" className="bub-checks" />
            </div>
          </div>
        </div>
        <div className="hero-board">{board}</div>
      </div>
    </section>
  );
}

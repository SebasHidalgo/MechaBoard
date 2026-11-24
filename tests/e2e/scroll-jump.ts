import type { CDPSession, Page } from "@playwright/test";

// Scroll-jump detector: records scrollY every frame and flags movement the gesture did not cause.

type Sample = { t: number; y: number; want: number | null; tops: number[] };
type Recorder = {
  rec: boolean;
  want: number | null;
  names: string[];
  samples: Sample[];
  shifts: { t: number; v: number; src: string }[];
};
declare global {
  interface Window {
    __jump?: Recorder;
  }
}

export type Gesture = {
  dir: "down" | "up";
  speed: number; // px per second
  from?: number;
  to?: number;
  // Change the viewport height by this much halfway through (address bar).
  bar?: number;
};

export type Jump = { kind: string; at: number; detail: string };

// Installs the per-frame recorder; call before goto.
export async function installRecorder(page: Page) {
  await page.addInitScript(() => {
    const r: Recorder = {
      rec: false,
      want: null,
      names: [],
      samples: [],
      shifts: [],
    };
    window.__jump = r;
    let resizedAt = -1e9;
    addEventListener("resize", () => (resizedAt = performance.now()));
    try {
      new PerformanceObserver((list) => {
        if (!r.rec) return;
        for (const e of list.getEntries() as unknown as {
          startTime: number;
          value: number;
          sources?: { node?: Element }[];
        }[])
          // The simulated address bar moves fixed elements by design; in-flow blocks are checked below.
          if (e.startTime - resizedAt > 300)
            r.shifts.push({
              t: e.startTime,
              v: e.value,
              src: (e.sources ?? [])
                .map((s) => {
                  const n = s.node;
                  if (!n) return "?";
                  const c = typeof n.className === "string" ? n.className : "";
                  return `${n.nodeName.toLowerCase()}.${c.split(" ")[0]}`;
                })
                .join(","),
            });
      }).observe({ type: "layout-shift", buffered: false });
    } catch {
      // WebKit has no layout-shift entries; the in-flow blocks below cover it.
    }
    // Layout position, ignoring transforms (offset chain, not getBoundingClientRect).
    const layoutTop = (n: HTMLElement) => {
      let y = 0;
      for (let e: HTMLElement | null = n; e; e = e.offsetParent as HTMLElement)
        y += e.offsetTop;
      return y;
    };
    const blocks = () =>
      [...document.querySelectorAll<HTMLElement>("main > *, main h2")].filter(
        (n) =>
          !n.closest(".sticky") &&
          !n.closest("[data-story-card]") &&
          getComputedStyle(n).position !== "fixed" &&
          n.getClientRects().length,
      );
    let els: HTMLElement[] = [];
    (window as unknown as { __jumpStart: () => void }).__jumpStart = () => {
      els = blocks();
      r.names = els.map(
        (n) =>
          `${n.nodeName.toLowerCase()}${n.id ? "#" + n.id : ""}.${(n.className || "").toString().split(" ")[0]}`,
      );
      // Self-test hook: fault injection timed from the start of recording.
      (window as unknown as { __jumpInject?: () => void }).__jumpInject?.();
    };
    const frame = () => {
      if (r.rec)
        r.samples.push({
          t: performance.now(),
          y: scrollY,
          want: r.want,
          tops: els.map(layoutTop),
        });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

// Real browsers keep svh fixed while the address bar moves; freeze it at the load height.
export async function freezeSvh(page: Page) {
  await page.evaluate(() => {
    const px = innerHeight / 100;
    const fix = (v: string) =>
      v.replace(/(-?\d*\.?\d+)svh/g, (_, n) => `${(+n * px).toFixed(2)}px`);
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if ("style" in rule) {
          const s = (rule as CSSStyleRule).style;
          for (const prop of [...s])
            if (s.getPropertyValue(prop).includes("svh"))
              s.setProperty(
                prop,
                fix(s.getPropertyValue(prop)),
                s.getPropertyPriority(prop),
              );
        }
        if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    for (const el of document.querySelectorAll<HTMLElement>("[style*=svh]"))
      el.setAttribute("style", fix(el.getAttribute("style")!));
  });
}

const maxScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight - innerHeight);

// Real finger drags on Chromium: CDP touch events, so the compositor scrolls natively.
// (Input.synthesizeScrollGesture with a touch source does not scroll in headless.)
async function cdpSwipe(
  cdp: CDPSession,
  page: Page,
  distance: number,
  speed: number,
) {
  const vp = page.viewportSize()!;
  const x = Math.round(vp.width / 2);
  const sign = Math.sign(distance);
  const reach = Math.round(vp.height * 0.6);
  const step = Math.max(4, Math.round((speed * 16) / 1000));
  let left = Math.abs(distance);
  while (left > 1) {
    const d = Math.min(reach, left);
    const y0 = Math.round(sign > 0 ? vp.height * 0.8 : vp.height * 0.2);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y: y0 }],
    });
    for (let m = step; m < d + step; m += step) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: Math.round(y0 - sign * Math.min(m, d)) }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    left -= d;
  }
}

// WebKit: native scroll moved per frame, and the intended position recorded beside it.
async function frameSwipe(page: Page, distance: number, speed: number) {
  await page.evaluate(
    ([distance, speed]) =>
      new Promise<void>((done) => {
        const r = window.__jump!;
        const max = document.documentElement.scrollHeight - innerHeight;
        let moved = 0;
        let last = performance.now();
        const base = scrollY;
        const sign = Math.sign(distance);
        const step = (now: number) => {
          moved = Math.min(
            Math.abs(distance),
            moved + (speed * (now - last)) / 1000,
          );
          last = now;
          const y = Math.max(0, Math.min(max, base + sign * moved));
          r.want = y;
          scrollTo({ top: y, behavior: "instant" });
          if (moved < Math.abs(distance)) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      }),
    [distance, speed] as const,
  );
}

export async function runGesture(page: Page, g: Gesture): Promise<Jump[]> {
  const engine = page.context().browser()!.browserType().name();
  const max = await maxScroll(page);
  const from = g.from ?? (g.dir === "down" ? 0 : max);
  const to = g.to ?? (g.dir === "down" ? max : 0);
  await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), from);
  await page.waitForTimeout(400);
  const cdp =
    engine === "chromium" ? await page.context().newCDPSession(page) : null;
  const swipe = (d: number) =>
    cdp ? cdpSwipe(cdp, page, d, g.speed) : frameSwipe(page, d, g.speed);

  await page.evaluate(() => {
    (window as unknown as { __jumpStart: () => void }).__jumpStart();
    const r = window.__jump!;
    r.samples = [];
    r.shifts = [];
    r.want = null;
    r.rec = true;
  });
  const total = to - from;
  if (g.bar) {
    await swipe(total / 2);
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width: vp.width, height: vp.height + g.bar });
    await swipe(total / 2);
  } else await swipe(total);
  // Anything that moves after the finger stops is not the visitor's doing.
  await page.waitForTimeout(800);
  const res = await page.evaluate(() => {
    const r = window.__jump!;
    r.rec = false;
    return { samples: r.samples, shifts: r.shifts, names: r.names };
  });
  await cdp?.detach();
  const out = analyse(res.samples, res.shifts, res.names, g);
  // Guard the detector itself: a gesture that never scrolled proves nothing.
  const end = res.samples.at(-1)?.y ?? from;
  if (Math.abs(end - from) < Math.abs(total) * 0.9 - 2)
    out.push({
      kind: "gesture did not scroll",
      at: Math.round(from),
      detail: `moved ${Math.round(end - from)} of ${Math.round(total)} px`,
    });
  return out;
}

export function analyse(
  samples: Sample[],
  shifts: Recorder["shifts"],
  names: string[],
  g: Gesture,
): Jump[] {
  const out: Jump[] = [];
  const sign = g.dir === "down" ? 1 : -1;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const dy = b.y - a.y;
    const at = Math.round(a.y);
    if (b.want !== null) {
      // Driven per frame: the page must sit exactly where the finger put it.
      if (Math.abs(b.y - b.want) > 2)
        out.push({
          kind: "moved on its own",
          at,
          detail: `${(b.y - b.want).toFixed(1)} px off the finger`,
        });
    } else {
      const dt = Math.max(16, b.t - a.t);
      const allowed = ((g.speed * dt) / 1000) * 2 + 30;
      if (dy * sign < -2)
        out.push({
          kind: "against the gesture",
          at,
          detail: `${dy.toFixed(1)} px`,
        });
      else if (Math.abs(dy) > allowed)
        out.push({
          kind: "faster than the gesture",
          at,
          detail: `${dy.toFixed(1)} px in ${dt.toFixed(0)} ms (allowed ${allowed.toFixed(0)})`,
        });
    }
    // svh is frozen, so in-flow blocks must hold even across the address-bar resize.
    for (let k = 0; k < a.tops.length; k++) {
      const d = b.tops[k] - a.tops[k];
      if (Math.abs(d) > 1)
        out.push({
          kind: "layout shift",
          at,
          detail: `${names[k]} moved ${d.toFixed(1)} px`,
        });
    }
  }
  for (const s of shifts)
    if (s.v > 0.0005)
      out.push({
        kind: "layout-shift entry",
        at: -1,
        detail: `${s.v.toFixed(4)} ${s.src}`,
      });
  return out;
}

export const sectionTop = (page: Page, sel: string) =>
  page.evaluate(
    (sel) => document.querySelector(sel)!.getBoundingClientRect().top + scrollY,
    sel,
  );

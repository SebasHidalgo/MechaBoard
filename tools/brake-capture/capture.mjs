// Stills and poster from the live landing story: serve a NEXT_PUBLIC_BRAKE_TEST=1 build, then node tools/brake-capture/capture.mjs [baseUrl] [stills|poster]
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next/package.json"))("sharp");

const BASE = process.argv[2] ?? "http://localhost:3600";
const ONLY = process.argv[3];
const ROOT = process.cwd();
// Transparent margin around the brake in the stills, as a share of the frame.
const MARGIN = 0.07;

const STILLS = {
  llega: 0.06,
  diagnostico: 0.29,
  cotizacion: 0.515,
  reparacion: 0.65,
  entrega: 0.857,
  vuelve: 0.97,
};

const JOBS = [
  ...Object.entries(STILLS).map(([id, p]) => ({
    kind: "stills",
    p,
    w: 1200,
    h: 900,
    // Rendered large: the brake is cropped and scaled into the margin.
    ss: 3,
    out: join(ROOT, "public/brake-story", `still-${id}.webp`),
  })),
  {
    kind: "poster",
    p: 0,
    w: 1400,
    h: 1400,
    ss: 2,
    // The poster must match the scene at p = 0 one to one, so no reframing.
    fixed: true,
    out: join(ROOT, "public/models/brake/poster.webp"),
  },
].filter((j) => !ONLY || j.kind === ONLY);

// Only the canvas paints; it fills the viewport.
const STYLE = `
html, body { background: transparent !important; }
body * { visibility: hidden !important; }
[data-brake-scene], [data-brake-scene] * { visibility: visible !important; }
.lc-canvas { inset: 0 !important; }
`;

const LIVE = '[data-brake-story="live"]';

async function goTo(page, p) {
  await page.evaluate(
    ([sel, p]) => {
      const el = document.querySelector(sel);
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: top + (el.offsetHeight - window.innerHeight) * p,
        behavior: "instant",
      });
    },
    [LIVE, p],
  );
  // The story reached this progress and the canvas drew it.
  await page.waitForFunction(
    ([sel, want]) => {
      const p = document.querySelector(sel).style.getPropertyValue("--story-p");
      const scene = document.querySelector("[data-brake-scene]");
      return Math.abs(Number(p) - want) < 0.002 && scene?.dataset.settled === p;
    },
    [LIVE, p],
    { timeout: 30_000 },
  );
  return page.evaluate(
    ([sel]) => ({
      p: document.querySelector(sel).style.getPropertyValue("--story-p"),
      clipped: document.querySelector("[data-brake-scene]").dataset.clipped,
    }),
    [LIVE],
  );
}

async function frame(buf, job) {
  const W = job.w * job.ss;
  const H = job.h * job.ss;
  const { info } = await sharp(buf)
    .trim({ threshold: 1 })
    .toBuffer({ resolveWithObject: true });
  const left = -info.trimOffsetLeft;
  const top = -info.trimOffsetTop;
  const edges = {
    left: left / W,
    top: top / H,
    right: (W - left - info.width) / W,
    bottom: (H - top - info.height) / H,
  };
  const round = (o) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(3)]));
  if (Math.min(...Object.values(edges)) <= 0)
    throw new Error(`cropped: ${JSON.stringify(round(edges))}`);
  let png = buf;
  let scale = 1;
  if (!job.fixed) {
    // Centre the brake and scale it to the margin on its limiting side.
    const crop = await sharp(buf)
      .extract({ left, top, width: info.width, height: info.height })
      .toBuffer();
    scale = Math.min(
      (job.w * (1 - 2 * MARGIN)) / info.width,
      (job.h * (1 - 2 * MARGIN)) / info.height,
    );
    const cw = Math.round(info.width * scale);
    const ch = Math.round(info.height * scale);
    const inner = await sharp(crop)
      .resize(cw, ch, { kernel: "lanczos3" })
      .toBuffer();
    png = await sharp({
      create: {
        width: job.w,
        height: job.h,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: inner,
          left: Math.round((job.w - cw) / 2),
          top: Math.round((job.h - ch) / 2),
        },
      ])
      .png()
      .toBuffer();
  } else {
    png = await sharp(buf)
      .resize(job.w, job.h, { kernel: "lanczos3" })
      .png()
      .toBuffer();
    scale = 1 / job.ss;
  }
  const webp = await sharp(png)
    .webp({ quality: 78, alphaQuality: 90, effort: 6 })
    .toBuffer();
  return { rendered: round(edges), scale: +scale.toFixed(3), webp };
}

const browser = await chromium.launch({
  args: ["--use-angle=gl", "--enable-gpu"],
});
const groups = Map.groupBy(JOBS, (j) => `${j.w}x${j.h}@${j.ss}`);
for (const jobs of groups.values()) {
  const { w, h, ss } = jobs[0];
  const page = await browser.newPage({
    viewport: { width: w * ss, height: h * ss },
    deviceScaleFactor: 1,
  });
  await page.addInitScript(() => {
    window.__brakeTest = { live: true };
  });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: STYLE });
  for (const job of jobs) {
    const state = await goTo(page, job.p);
    const buf = await page.screenshot({
      omitBackground: true,
      animations: "disabled",
    });
    const { webp, ...info } = await frame(buf, job);
    mkdirSync(dirname(job.out), { recursive: true });
    writeFileSync(job.out, webp);
    console.log(
      JSON.stringify({ out: job.out, ...state, ...info, bytes: webp.length }),
    );
  }
  await page.close();
}
await browser.close();

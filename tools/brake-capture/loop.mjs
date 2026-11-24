// Hero loop for touch devices: serve a NEXT_PUBLIC_BRAKE_TEST=1 build, then node tools/brake-capture/loop.mjs [baseUrl]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { goToProgress } from "./story.mjs";

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next/package.json"))("sharp");

// pnpm skips ffmpeg-static's download (CI would fetch ~70 MB per run): fetch it here, once, when missing.
function ffmpegBinary() {
  const bin = require("ffmpeg-static");
  if (bin && existsSync(bin)) return bin;
  console.log("FFmpeg is missing; downloading it once (ffmpeg-static)…");
  try {
    execFileSync(
      process.execPath,
      [require.resolve("ffmpeg-static/install.js")],
      { stdio: "inherit" },
    );
  } catch {}
  if (bin && existsSync(bin)) return bin;
  console.error(
    "FFmpeg could not be installed. Run `node node_modules/ffmpeg-static/install.js` and try again.",
  );
  process.exit(1);
}
const ffmpeg = ffmpegBinary();

const BASE = process.argv[2] ?? "http://localhost:3600";
const ROOT = process.cwd();
const OUT = join(ROOT, "public/landing");
// Assembled → apart: the story's own take-apart, then played back in reverse.
const FROM = 0;
const TO = 0.52;
const FRAMES = 72;
const FPS = 24;
const SIZE = 720;
const RENDER = 1080;

const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
const surface = css.match(/--color-surface:\s*(#[0-9a-f]{6})/i)[1];

const STYLE = `
html, body { background: ${surface} !important; }
body * { visibility: hidden !important; }
[data-brake-scene], [data-brake-scene] * { visibility: visible !important; }
.canvas { inset: 0 !important; }
`;

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

const dir = mkdtempSync(join(tmpdir(), "brake-loop-"));
const browser = await chromium.launch({
  args: ["--use-angle=gl", "--enable-gpu"],
});
const page = await browser.newPage({
  viewport: { width: RENDER, height: RENDER },
});
await page.addInitScript(() => {
  window.__brakeTest = { live: true };
});
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.addStyleTag({ content: STYLE });

const shots = [];
for (let i = 0; i < FRAMES; i++) {
  const p = FROM + (TO - FROM) * ease(i / (FRAMES - 1));
  // Waits for this frame's own progress, so no frame repeats the previous one.
  await goToProgress(page, p);
  const buf = await page.screenshot({ animations: "disabled" });
  shots.push(
    await sharp(buf)
      .resize(SIZE, SIZE, { kernel: "lanczos3" })
      .png()
      .toBuffer(),
  );
}
await browser.close();

// Ping-pong: apart, then back together, with no repeated end frames.
const order = [...shots, ...shots.slice(1, -1).reverse()];
order.forEach((png, i) =>
  writeFileSync(join(dir, `f${String(i).padStart(4, "0")}.png`), png),
);
const input = ["-y", "-framerate", String(FPS), "-i", join(dir, "f%04d.png")];
const mp4 = join(OUT, "hero-loop.mp4");
const webm = join(OUT, "hero-loop.webm");
execFileSync(ffmpeg, [
  ...input,
  "-c:v",
  "libx264",
  "-preset",
  "veryslow",
  "-crf",
  "23",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  "-an",
  mp4,
]);
execFileSync(ffmpeg, [
  ...input,
  "-c:v",
  "libvpx-vp9",
  "-pix_fmt",
  "yuv420p",
  "-crf",
  "36",
  "-b:v",
  "0",
  "-row-mt",
  "1",
  "-an",
  webm,
]);
// WebM ships only when it beats the MP4.
if (statSync(webm).size >= statSync(mp4).size) rmSync(webm);
// The poster is the first frame: the LCP image on phones.
await sharp(shots[0])
  .webp({ quality: 80, effort: 6 })
  .toFile(join(OUT, "hero-loop.webp"));
rmSync(dir, { recursive: true, force: true });
for (const f of ["hero-loop.mp4", "hero-loop.webm", "hero-loop.webp"])
  try {
    console.log(f, statSync(join(OUT, f)).size, "B");
  } catch {
    console.log(f, "not kept");
  }

// Draws the tab icons, the phone icons and the share image from the tokens: node tools/brand/images.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { brand } from "../../src/lib/brand.ts";
import { color } from "../../src/lib/tokens.ts";

const ROOT = join(import.meta.dirname, "../..");
const out = (path) => join(ROOT, path);

// E's mark: the answer's speech bubble, vermilion with an ink rule and offset, an ink M inside.
export function markSvg({ size = 32, ground = null, inset = 0 } = {}) {
  const s = 32 + inset * 2;
  const g = ground ? `<rect width="${s}" height="${s}" fill="${ground}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-inset - 1} ${-inset - 1} ${s} ${s}">${g}<rect x="4.25" y="4.25" width="25.5" height="21.5" rx="5" fill="${color.ink}"/><path d="M6 21 L3.5 30 L14 21 Z" fill="${color.ink}"/><rect x="1.25" y="1.25" width="25.5" height="21.5" rx="5" fill="${color.accent}" stroke="${color.ink}" stroke-width="2.5"/><path d="M7.5 18 V6 H11.3 L14 10.6 L16.7 6 H20.5 V18 H17.2 V11.6 L14 16.2 L10.8 11.6 V18 Z" fill="${color.ink}"/></svg>`;
}

const font = (file) =>
  `data:font/woff2;base64,${readFileSync(out(`src/lib/fonts/${file}`)).toString("base64")}`;

const FACES = `@font-face{font-family:Display;src:url(${font("big-shoulders.woff2")}) format("woff2");font-weight:100 900}@font-face{font-family:Text;src:url(${font("atkinson-next.woff2")}) format("woff2");font-weight:200 800}`;

const bubble = (text, x, y, deg, big = false) =>
  `<span class="b${big ? " ans" : ""}" style="left:${x}px;top:${y}px;transform:rotate(${deg}deg)">${text}</span>`;

// The share image: the poster's question, its noise and the answer on top, the tagline below.
const OG = `<!doctype html><html><head><meta charset="utf-8"><style>${FACES}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;background:${color.accent};color:${color.ink};font-family:Text}
.brand{position:absolute;left:64px;top:52px;font:900 52px/1 Display}
.q{position:absolute;left:60px;top:140px;font:800 168px/0.9 Display;letter-spacing:-0.005em}
.tag{position:absolute;left:64px;bottom:56px;width:620px;font:700 30px/1.25 Text}
.b{position:absolute;display:inline-flex;align-items:center;height:56px;padding:0 24px;border:3px solid ${color.ink};border-radius:999px;background:${color.surfacePaper};box-shadow:4px 4px 0 ${color.ink};font:700 24px/1 Text;white-space:nowrap}
.ans{height:118px;padding:0 40px;background:${color.ink};color:${color.accent};font:900 88px/1 Display;box-shadow:6px 6px 0 ${color.surfacePaper}}
</style></head><body>
<p class="brand">${brand.name}</p>
<h1 class="q">¿Ya está<br>mi carro?</h1>
${bubble("¿Ya lo revisaron?", 760, 300, -3)}
${bubble("Llamada perdida (3)", 690, 372, 2)}
${bubble("¿Me lo tienen para hoy?", 820, 444, -2)}
${bubble("¿Y?", 1080, 380, 6)}
${bubble("¿Cuánto me va a salir?", 700, 516, 1)}
${bubble("Ya está.", 780, 148, -4, true)}
<p class="tag">${brand.tagline}</p>
</body></html>`;

async function shoot(page, html, width, height, path, transparent) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({
    omitBackground: transparent,
    clip: { x: 0, y: 0, width, height },
  });
  if (path) writeFileSync(out(path), png);
  return png;
}

const page$ = (svg) =>
  `<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`;

// An .ico holding PNG images (Vista and later read them).
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, at);
    head.writeUInt8(size >= 256 ? 0 : size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.png)]);
}

if (process.argv[1] === import.meta.filename) {
  mkdirSync(out("public/icons"), { recursive: true });
  writeFileSync(out("src/app/icon.svg"), markSvg() + "\n");
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const small = [];
  for (const size of [16, 32, 48])
    small.push({
      size,
      png: await shoot(page, page$(markSvg({ size })), size, size, null, true),
    });
  writeFileSync(out("src/app/favicon.ico"), ico(small));
  await shoot(
    page,
    page$(markSvg({ size: 180, ground: color.surface, inset: 5 })),
    180,
    180,
    "src/app/apple-icon.png",
    false,
  );
  await shoot(
    page,
    page$(markSvg({ size: 192 })),
    192,
    192,
    "public/icons/icon-192.png",
    true,
  );
  await shoot(
    page,
    page$(markSvg({ size: 512 })),
    512,
    512,
    "public/icons/icon-512.png",
    true,
  );
  // Maskable: the bubble inside the middle 80 %, on bone to the edges.
  await shoot(
    page,
    page$(markSvg({ size: 512, ground: color.surface, inset: 9 })),
    512,
    512,
    "public/icons/maskable-512.png",
    false,
  );
  await shoot(
    page,
    OG,
    1200,
    630,
    "src/app/(marketing)/opengraph-image.png",
    false,
  );
  await browser.close();
}

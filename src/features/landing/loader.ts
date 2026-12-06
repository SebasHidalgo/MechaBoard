// The landing's loader, «La persiana» (docs/design-system.md, "Loader"); /privacidad names its key.
export const LOADER_KEY = "mb-persiana";

const MARKUP = `<div class="ldr-slats"></div><span class="ldr-sign">Abierto</span><span class="ldr-bar"></span>`;

const CSS = `
.ldr{position:fixed;inset:0;z-index:var(--z-index-loader);pointer-events:none;display:grid;place-items:center;overflow:hidden;background:var(--color-surface-sunken);color:var(--color-ink);font-family:var(--font-display);animation:ldr-cap .3s var(--ease-in) 1.2s forwards}
@keyframes ldr-cap{to{opacity:0;visibility:hidden}}
.ldr-slats{position:absolute;inset:0;background:repeating-linear-gradient(to bottom,var(--color-surface-sunken) 0 26px,var(--color-border-field) 26px 28px,var(--color-surface-paper) 28px 30px)}
.ldr-bar{position:absolute;left:0;right:0;bottom:0;height:22px;background:var(--color-surface-inverse)}
.ldr-sign{position:relative;padding:12px 30px;border:3px solid var(--color-ink);border-radius:14px;background:var(--color-accent);font-weight:900;font-size:56px;line-height:1;box-shadow:5px 5px 0 var(--color-ink);transform-origin:50% -60px;animation:ldr-swing .85s var(--ease-standard) both}
.ldr-sign::before{content:"";position:absolute;left:50%;top:-62px;width:2px;height:60px;background:var(--color-ink)}
@keyframes ldr-swing{0%{transform:rotate(14deg)}35%{transform:rotate(-9deg)}65%{transform:rotate(4deg)}100%{transform:none}}
.ldr.is-out{transform:translateY(-102%);transition:transform .3s var(--ease-in)}
`;

// Self-contained: it runs as an inline script before the page paints, outside React, so the page hydrates untouched.
function boot(markup: string, css: string, key: string) {
  // The sign has swung by 0.9 s; the shutter starts rising by 1.2 s and is gone 0.3 s later.
  const MIN = 1000;
  const CAP = 1200;
  // Automated runs see the page as it is.
  if (navigator.webdriver) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    return;
  }
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const el = document.createElement("div");
  el.className = "ldr";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = markup;
  document.documentElement.appendChild(el);
  const start = performance.now();
  Promise.race([
    Promise.all([document.fonts.ready, wait(MIN)]),
    wait(Math.max(0, CAP - start)),
  ]).then(() => {
    el.style.animation = "none";
    el.classList.add("is-out");
    setTimeout(() => el.remove(), 350);
  });
}

// The inline script's text; "<" escaped so its data cannot end the script tag.
export function loaderScript(): string {
  const data = (v: unknown) => JSON.stringify(v).replaceAll("<", "\\u003c");
  return `(${boot.toString()})(${data(MARKUP)},${data(CSS)},${data(LOADER_KEY)})`;
}

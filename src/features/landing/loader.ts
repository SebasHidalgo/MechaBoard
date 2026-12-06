import { brand } from "@/lib/brand";

// The landing's loading animation, options for Guillermo to choose from (docs/design-system.md, "Loader").
const LOADERS = [
  {
    id: "pila",
    name: "La pila",
    line: "Las preguntas caen y se apilan; «Ya está.» cae encima y la pila se va con la pantalla.",
  },
  {
    id: "placa",
    name: "La placa",
    line: "Una placa se escribe letra por letra y el último dígito se estampa en bermellón.",
  },
  {
    id: "pizarra",
    name: "La pizarra",
    line: "Una tarjeta salta columna por columna hasta «Listo» y recibe su «Ya está».",
  },
  {
    id: "check",
    name: "Doble check",
    line: "«¿Ya está mi carro?», la respuesta, ✓ y luego ✓✓; un círculo se cierra sobre ella.",
  },
  {
    id: "persiana",
    name: "La persiana",
    line: "La cortina metálica del taller, con su rótulo «Abierto», sube y deja ver la página.",
  },
] as const;

const check =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13l5 5L21 5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const plate = "BÑT-48";

const MARKUP: Record<string, string> = {
  pila: `<div class="ldr-stack"><span class="ldr-b" style="--i:0">¿Ya está mi carro?</span><span class="ldr-b" style="--i:1">Llamada perdida (3)</span><span class="ldr-b" style="--i:2">¿Me lo tienen para hoy?</span><span class="ldr-b" style="--i:3">¿Y?</span><span class="ldr-ans">Ya está.</span></div>`,
  placa: `<div class="ldr-plate"><small>Costa Rica</small><span>${[...plate].map((c, i) => `<i style="--i:${i}">${c}</i>`).join("")}<b>2</b></span></div><p class="ldr-name">${brand.name}</p>`,
  pizarra: `<div class="ldr-board"><div><p>Recibido</p></div><div><p>En reparación</p></div><div><p>Listo</p></div><span class="ldr-card"><b>BÑT-482</b>Toyota Hilux<em>${check}Ya está</em></span></div>`,
  check: `<div class="ldr-chat"><span class="ldr-q">¿Ya está mi carro?</span><span class="ldr-a">Ya está.<span class="ldr-c1">${check}</span><span class="ldr-c2">${check}</span></span></div>`,
  persiana: `<div class="ldr-slats"></div><span class="ldr-sign">Abierto</span><span class="ldr-bar"></span>`,
};

const CSS = `
.ldr{position:fixed;inset:0;z-index:var(--z-index-loader);pointer-events:none;display:grid;place-items:center;overflow:hidden;background:var(--color-accent);color:var(--color-ink);font-family:var(--font-display);animation:ldr-cap .3s var(--ease-in) 1.2s forwards}
@keyframes ldr-cap{to{opacity:0;visibility:hidden}}
@keyframes ldr-drop{0%{opacity:0;transform:translateY(-70vh) rotate(var(--r,0deg))}60%{opacity:1;transform:translateY(8px) rotate(var(--r,0deg));animation-timing-function:var(--ease-standard)}100%{opacity:1;transform:translateY(0) rotate(var(--r,0deg))}}
@keyframes ldr-pop{0%{opacity:0;transform:scale(.4)}70%{opacity:1;transform:scale(1.08)}100%{opacity:1;transform:none}}
.ldr-stack{display:grid;justify-items:center;gap:6px}
.ldr-b{display:inline-flex;align-items:center;height:40px;padding:0 16px;border:2px solid var(--color-ink);border-radius:999px;background:var(--color-surface-paper);box-shadow:3px 3px 0 var(--color-ink);font-family:var(--font-sans);font-weight:700;font-size:16px;animation:ldr-drop .4s var(--ease-standard) calc(var(--i)*80ms) both}
.ldr-b:nth-child(odd){--r:-4deg}.ldr-b:nth-child(even){--r:3deg}
.ldr-ans{margin-top:10px;padding:6px 26px;border:3px solid var(--color-ink);border-radius:999px;background:var(--color-surface-inverse);color:var(--color-accent);font-weight:900;font-size:64px;line-height:1;--r:-3deg;animation:ldr-drop .36s var(--ease-in) .44s both}
.ldr--pila.is-out{transform:translateY(105%);transition:transform .3s var(--ease-in)}
.ldr-plate{display:grid;justify-items:center;padding:10px 26px 14px;border:4px solid var(--color-ink);border-radius:14px;background:var(--color-surface-raised);box-shadow:6px 6px 0 var(--color-ink)}
.ldr-plate small{font-family:var(--font-sans);font-weight:700;font-size:13px;letter-spacing:.22em;text-transform:uppercase;color:var(--color-ink-muted)}
.ldr-plate>span{display:flex;font-family:var(--font-mono);font-weight:700;font-size:clamp(56px,14vw,112px);letter-spacing:.06em;line-height:1}
.ldr-plate i{font-style:normal;animation:ldr-pop .2s var(--ease-standard) calc(var(--i)*70ms) both}
.ldr-plate b{margin-left:4px;padding:0 6px;border-radius:8px;background:var(--color-accent);animation:ldr-stamp .32s var(--ease-standard) .5s both}
@keyframes ldr-stamp{0%{opacity:0;transform:scale(2.2) rotate(-8deg)}100%{opacity:1;transform:none}}
.ldr-name{position:absolute;bottom:32px;font-weight:900;font-size:28px}
.ldr--placa.is-out{transform:translateY(-105%);transition:transform .3s var(--ease-in)}
.ldr--pizarra{background:var(--color-surface)}
.ldr-board{position:relative;display:grid;grid-template-columns:repeat(3,min(28vw,180px));gap:10px}
.ldr-board>div{height:170px;padding:10px;border:2px solid var(--color-ink);border-radius:18px;background:var(--color-surface-paper)}
.ldr-board>div:last-of-type{background:var(--color-accent)}
.ldr-board p{font-family:var(--font-sans);font-weight:700;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:var(--color-ink)}
.ldr-card{position:absolute;left:10px;top:42px;display:grid;gap:2px;width:calc(min(28vw,180px) - 20px);padding:10px;border:2px solid var(--color-ink);border-radius:14px;background:var(--color-surface-raised);box-shadow:3px 3px 0 var(--color-ink);font-family:var(--font-sans);font-size:14px;animation:ldr-hop .62s var(--ease-standard) .04s both}
.ldr-card b{font-family:var(--font-mono);letter-spacing:.06em}
.ldr-card em{display:inline-flex;align-items:center;gap:4px;justify-self:start;margin-top:4px;padding:2px 8px;border:1.5px solid var(--color-ink);border-radius:999px;background:var(--color-accent);font-style:normal;font-weight:700;font-size:13px;animation:ldr-pop .24s var(--ease-standard) .66s both}
.ldr-card svg,.ldr-a svg{width:1em;height:1em}
@keyframes ldr-hop{0%{transform:translate(0,0)}25%{transform:translate(0,0)}40%{transform:translate(calc(100% + 30px),-22px)}50%{transform:translate(calc(100% + 30px),0)}65%{transform:translate(calc(100% + 30px),0)}80%{transform:translate(calc(200% + 60px),-22px)}100%{transform:translate(calc(200% + 60px),0)}}
.ldr--pizarra.is-out{opacity:0;transform:scale(.98);transition:opacity .3s var(--ease-in),transform .3s var(--ease-in)}
.ldr--check{background:var(--color-surface)}
.ldr-chat{display:grid;gap:14px;justify-items:start}
.ldr-q,.ldr-a{display:inline-flex;align-items:center;gap:6px;padding:10px 20px;border:2px solid var(--color-ink);border-radius:999px;box-shadow:3px 3px 0 var(--color-ink);animation:ldr-pop .3s var(--ease-standard) both}
.ldr-q{background:var(--color-surface-paper);font-family:var(--font-sans);font-weight:700;font-size:20px}
.ldr-a{justify-self:end;background:var(--color-accent);font-weight:900;font-size:48px;line-height:1;animation-delay:.3s}
.ldr-c1,.ldr-c2{display:inline-flex;font-size:30px;animation:ldr-pop .2s var(--ease-standard) both}
.ldr-c1{animation-delay:.55s}.ldr-c2{margin-left:-18px;animation-delay:.7s}
.ldr--check{clip-path:circle(150% at 50% 50%)}
.ldr--check.is-out{clip-path:circle(0% at 50% 50%);transition:clip-path .3s var(--ease-in)}
.ldr--persiana{background:var(--color-surface-sunken)}
.ldr-slats{position:absolute;inset:0;background:repeating-linear-gradient(to bottom,var(--color-surface-sunken) 0 26px,var(--color-border-field) 26px 28px,var(--color-surface-paper) 28px 30px)}
.ldr-bar{position:absolute;left:0;right:0;bottom:0;height:22px;background:var(--color-surface-inverse)}
.ldr-sign{position:relative;padding:12px 30px;border:3px solid var(--color-ink);border-radius:14px;background:var(--color-accent);font-weight:900;font-size:56px;line-height:1;box-shadow:5px 5px 0 var(--color-ink);transform-origin:50% -60px;animation:ldr-swing .85s var(--ease-standard) both}
.ldr-sign::before{content:"";position:absolute;left:50%;top:-62px;width:2px;height:60px;background:var(--color-ink)}
@keyframes ldr-swing{0%{transform:rotate(14deg)}35%{transform:rotate(-9deg)}65%{transform:rotate(4deg)}100%{transform:none}}
.ldr--persiana.is-out{transform:translateY(-102%);transition:transform .3s var(--ease-in)}
.ldr-pick{position:fixed;right:12px;bottom:12px;z-index:var(--z-index-popover);display:flex;flex-wrap:wrap;align-items:center;gap:8px;max-width:calc(100vw - 24px);padding:8px 10px;border:2px solid var(--color-ink);border-radius:18px;background:var(--color-surface-paper);color:var(--color-ink);box-shadow:3px 3px 0 var(--color-ink);font-family:var(--font-sans);font-size:15px}
.ldr-pick label{display:flex;align-items:center;gap:8px;font-weight:700}
.ldr-pick select{min-height:44px;padding:0 10px;border:2px solid var(--color-border-field);border-radius:12px;background:var(--color-surface-raised);color:var(--color-ink);font:inherit}
.ldr-pick button{min-height:44px;padding:0 16px;border:2px solid var(--color-ink);border-radius:999px;background:var(--color-surface-inverse);color:var(--color-ink-inverse);font-family:var(--font-display);font-weight:800;font-size:17px;cursor:pointer}
.ldr-pick :focus-visible{outline:3px solid var(--color-focus);outline-offset:2px}
.ldr-pick small{flex-basis:100%;max-width:22rem;color:var(--color-ink-muted);font-size:13px}
@media (max-width:767px){.ldr-pick{bottom:84px}}
`;

// Self-contained: it runs as an inline script before the page paints, outside React, so the page hydrates untouched.
function boot(
  markup: Record<string, string>,
  options: [string, string, string][],
  css: string,
) {
  const KEY = "mb-loader";
  const SEEN = "mb-loader-visto";
  // Each option's point lands by 0.9 s; the exit starts by 1.2 s and takes 0.3 s.
  const MIN = 1000;
  const CAP = 1200;
  const params = new URLSearchParams(location.search);
  const asked = params.get("loader");
  if (asked && (asked === "ninguna" || Object.hasOwn(markup, asked)))
    localStorage.setItem(KEY, asked);
  // Automated runs see the page as it is unless they ask for a loader.
  if (navigator.webdriver && !asked) return;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  let current: HTMLElement | null = null;

  const play = (id: string, replay: boolean) => {
    current?.remove();
    current = null;
    if (still || !Object.hasOwn(markup, id)) return;
    const el = document.createElement("div");
    el.className = "ldr ldr--" + id;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = markup[id];
    document.documentElement.appendChild(el);
    current = el;
    const start = performance.now();
    const ready = replay
      ? wait(MIN)
      : Promise.all([document.fonts.ready, wait(MIN)]);
    const cap = wait(Math.max(0, CAP - (replay ? 0 : start)));
    Promise.race([ready, cap]).then(() => {
      el.style.animation = "none";
      el.classList.add("is-out");
      setTimeout(() => el.remove(), 350);
      if (current === el) current = null;
    });
  };

  const chosen = () => localStorage.getItem(KEY) || options[0][0];
  if (asked || !sessionStorage.getItem(SEEN)) {
    sessionStorage.setItem(SEEN, "1");
    play(chosen(), false);
  }

  const pick = () => {
    const box = document.createElement("div");
    box.className = "ldr-pick";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Animación de carga (solo en pruebas)");
    const label = document.createElement("label");
    label.textContent = "Carga";
    const select = document.createElement("select");
    for (const [id, name] of [...options, ["ninguna", "Ninguna", ""]]) {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = name;
      select.appendChild(o);
    }
    select.value = chosen();
    label.appendChild(select);
    const again = document.createElement("button");
    again.type = "button";
    again.textContent = "Repetir";
    const line = document.createElement("small");
    const say = () => {
      line.textContent =
        options.find((o) => o[0] === select.value)?.[2] ?? "Sin animación.";
    };
    say();
    select.addEventListener("change", () => {
      localStorage.setItem(KEY, select.value);
      say();
      play(select.value, true);
    });
    again.addEventListener("click", () => play(select.value, true));
    box.append(label, again, line);
    document.documentElement.appendChild(box);
  };
  if (document.readyState === "loading")
    addEventListener("DOMContentLoaded", pick);
  else pick();
}

// The inline script's text, never on production; "<" escaped so its data cannot end the script tag.
export function loaderScript(env: string | undefined): string | null {
  if (env === "production") return null;
  const options = LOADERS.map((l) => [l.id, l.name, l.line]);
  const data = (v: unknown) => JSON.stringify(v).replaceAll("<", "\\u003c");
  return `(${boot.toString()})(${data(MARKUP)},${data(options)},${data(CSS)})`;
}

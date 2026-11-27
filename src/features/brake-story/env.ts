// E2E hook: compiled in only with NEXT_PUBLIC_BRAKE_TEST=1, active only when a test sets window.__brakeTest.
declare global {
  interface Window {
    __brakeTest?: { live?: boolean; weak?: boolean };
  }
}

const testBuild = process.env.NEXT_PUBLIC_BRAKE_TEST === "1";

export function testMode() {
  return testBuild && typeof window !== "undefined" && !!window.__brakeTest;
}

// Software WebGL or a major performance caveat gets the stills. The verdict is kept per device
// (mechaboard.gl in localStorage); a first visit probes after the first paint, never in front of it.
// Without storage it probes on every visit. The probe runs when live 3D first becomes possible (a narrow
// window widening, or reduced motion turned off), before the story can load it; phones are never probed.
const GL_KEY = "mechaboard.gl";
// Live 3D only for a mouse on a wide screen; phones and tablets get the touch story. Mirrors @custom-variant live3d.
export const LIVE_3D =
  "(hover: hover) and (pointer: fine) and (min-width: 1024px)";
export const glProbe = `(function(){var d=document.documentElement,k="${GL_KEY}",c=null;${
  testBuild
    ? 'var t=window.__brakeTest;if(t&&t.live)return;if(t&&t.weak){d.dataset.gl="weak";return}'
    : ""
}var r=matchMedia("(prefers-reduced-motion: reduce)"),m=matchMedia("${LIVE_3D}"),z=false;function g(f){if(z||r.matches||!m.matches)return false;z=true;s(f);return true}if(!g(true)){var h=function(){if(g(false)){r.removeEventListener("change",h);m.removeEventListener("change",h)}};r.addEventListener("change",h);m.addEventListener("change",h)}function s(f){try{c=localStorage.getItem(k)}catch(_){}if(c==="weak"){d.dataset.gl="weak";return}if(c==="ok")return;if(f)requestAnimationFrame(function(){setTimeout(p,0)});else p()}function p(){var w=true;try{var v=document.createElement("canvas"),o={failIfMajorPerformanceCaveat:true},g=v.getContext("webgl2",o)||v.getContext("webgl",o);w=!g;if(g){var e=g.getExtension("WEBGL_debug_renderer_info"),r=e?String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)):"";w=/swiftshader|llvmpipe|softpipe|software|basic render/i.test(r);var l=g.getExtension("WEBGL_lose_context");if(l)l.loseContext()}}catch(_){}if(w)d.dataset.gl="weak";try{localStorage.setItem(k,w?"weak":"ok")}catch(_){}}})()`;

export function weakGl() {
  return document.documentElement.dataset.gl === "weak";
}

// The probe can land after hydration; components follow data-gl as it changes.
export function subscribeGl(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributeFilter: ["data-gl"] });
  return () => mo.disconnect();
}

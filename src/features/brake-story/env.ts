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

// Runs before first paint: software WebGL or a major performance caveat gets the stills.
export const glProbe = `(function(){var d=document.documentElement;try{${
  testBuild
    ? 'var t=window.__brakeTest;if(t&&t.live)return;if(t&&t.weak){d.dataset.gl="weak";return}'
    : ""
}if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;var c=document.createElement("canvas"),o={failIfMajorPerformanceCaveat:true},g=c.getContext("webgl2",o)||c.getContext("webgl",o),w=!g;if(g){var e=g.getExtension("WEBGL_debug_renderer_info"),r=e?String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)):"";w=/swiftshader|llvmpipe|softpipe|software|basic render/i.test(r);var l=g.getExtension("WEBGL_lose_context");if(l)l.loseContext()}if(w)d.dataset.gl="weak"}catch(_){d.dataset.gl="weak"}})()`;

export function weakGl() {
  return document.documentElement.dataset.gl === "weak";
}

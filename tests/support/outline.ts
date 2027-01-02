import type { Page } from "@playwright/test";

/** Prints what a page draws, as boxes and words, to look at it from the log. */
export async function outline(page: Page, name: string, max = 1700) {
  const got = await page.evaluate((limit) => {
    const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const seen = new Map<string, number[] | null>();
    const rgb = (c: string) => {
      if (!seen.has(c)) {
        cx.clearRect(0, 0, 1, 1);
        cx.fillStyle = c;
        cx.fillRect(0, 0, 1, 1);
        const d = [...cx.getImageData(0, 0, 1, 1).data];
        seen.set(c, d[3] < 20 ? null : d.slice(0, 3));
      }
      return seen.get(c)!;
    };
    const out: unknown[][] = [];
    const n = (v: number) => Math.round(v);
    const top = scrollY;
    for (const el of document.querySelectorAll("body, body *")) {
      if (el.closest("svg") && el.tagName !== "svg") continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.top + top > limit) continue;
      const s = getComputedStyle(el);
      if (s.clip !== "auto" && r.width < 3) continue;
      const fixed = s.position === "fixed" ? 1 : 0;
      if (el.tagName === "svg") { out.push(["i", n(r.left), n(r.top + top), n(r.width), n(r.height), rgb(s.color)]); continue; }
      const bg = rgb(s.backgroundColor);
      const b = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map((v) => n(parseFloat(v)));
      if (bg || b.some(Boolean))
        out.push(["b", n(r.left), n(r.top + top), n(r.width), n(r.height), bg, b, b.some(Boolean) ? rgb(b[0] ? s.borderTopColor : b[2] ? s.borderBottomColor : b[3] ? s.borderLeftColor : s.borderRightColor) : null, n(parseFloat(s.borderTopLeftRadius)) || 0, fixed]);
      for (const t of el.childNodes) {
        if (t.nodeType !== 3 || !t.textContent!.trim()) continue;
        const range = document.createRange();
        for (const m of t.textContent!.matchAll(/\S+/g)) {
          range.setStart(t, m.index!); range.setEnd(t, m.index! + m[0].length);
          const q = range.getClientRects()[0];
          if (q && q.width > 1) out.push(["t", n(q.left), n(q.top + top), n(q.width), n(q.height), m[0], n(parseFloat(s.fontSize)), n(Number(s.fontWeight)), rgb(s.color)]);
        }
      }
    }
    return out;
  }, max);
  const text = JSON.stringify(got);
  const size = page.viewportSize()!;
  for (let i = 0; i < text.length; i += 30_000)
    console.log(`BOX|${name}|${size.width}|${i / 30_000}|${text.slice(i, i + 30_000)}`);
}

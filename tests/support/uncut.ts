import type { Page } from "@playwright/test";

/** What a long word does to the page as it is: texts past the screen's edge, past a box that hides what overflows or past their own card's (one shortened on purpose, «…», not counted), and short words broken in two. */
export const cut = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const lines = (r: Range) =>
      [...r.getClientRects()].filter((b) => b.width > 1);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const text = node.textContent ?? "";
      const parent = node.parentElement;
      if (!text.trim() || !parent?.checkVisibility()) continue;
      if (parent.closest("script, style, .sr-only")) continue;
      const range = document.createRange();
      for (const { 0: word, index } of text.matchAll(/[\p{L}\p{N}]+/gu)) {
        if (word.length > 18) continue;
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        if (new Set(lines(range).map((b) => Math.round(b.top))).size > 1)
          out.push(`«${word}» broken in two`);
      }
      range.selectNodeContents(node);
      const right = Math.max(...lines(range).map((b) => b.right));
      let edge = document.documentElement.clientWidth;
      for (let el: Element | null = parent; el; el = el.parentElement) {
        const s = getComputedStyle(el);
        if (s.textOverflow === "ellipsis" || s.overflowX === "auto") {
          edge = Infinity;
          break;
        }
        const boxed = s.overflowX !== "visible" || s.borderRightWidth !== "0px";
        if (boxed && s.display !== "inline")
          edge = Math.min(edge, el.getBoundingClientRect().right);
      }
      if (right > edge + 1)
        out.push(
          `«${text.trim().slice(0, 30)}» ${Math.round(right - edge)} px past its edge`,
        );
    }
    return out;
  });

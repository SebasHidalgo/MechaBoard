import type { Page, Request } from "@playwright/test";

// An answer may ask for more: the page is still once this long has passed after the last one.
const STILL = 100;
// A request a test holds at the door never answers: the page leaves without it.
const HELD = 3_000;

// What the page asks for itself: an action, or a page's data; never a prefetch.
const own = (r: Request) => {
  const h = r.headers();
  return "next-action" in h || ("rsc" in h && !("next-router-prefetch" in h));
};

/** WebKit drops a page's requests as it starts to leave, and Next loads a dropped one's address over the new one: the page leaves once they have answered. */
export function leavesAnswered(page: Page) {
  const waiting = new Set<Request>();
  let last = -Infinity;
  const ended = (r: Request) => {
    if (waiting.delete(r)) last = Date.now();
  };
  page.on("request", (r) => own(r) && waiting.add(r));
  page.on("requestfinished", ended);
  page.on("requestfailed", ended);
  const goto = page.goto.bind(page);
  page.goto = async (url, options) => {
    const until = Date.now() + HELD;
    while (
      Date.now() < until &&
      (waiting.size > 0 || Date.now() - last < STILL)
    )
      await new Promise((next) => setTimeout(next, 10));
    // Those held stay with the page that asked.
    waiting.clear();
    return goto(url, options);
  };
}

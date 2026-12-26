import type { Page, Route } from "@playwright/test";
import type pg from "pg";

// Realtime kept out of a page, as when it is down: the page shows only what it read, so what is tested is the server's refusal.
export const withoutLive = (page: Page) =>
  page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) =>
    ws.close({ code: 1006 }),
  );

/** A signal on the person's own topic: every shop page they have open fetches again (docs/realtime.md). */
export const nudge = (db: pg.Pool, person: string) =>
  db.query("SELECT app.live_send($1, 'access', $2::uuid)", [
    `person:${person}`,
    person,
  ]);

// A live fetch is liveRefreshAction(new FormData()): its one part is the empty form, no field with it.
const isLiveFetch = (body: string | null) =>
  !!body &&
  body.includes('["$K1"]') &&
  (body.match(/name="/g) ?? []).length === 1;

/** How many live fetches the page has made since this was called. */
export function liveFetches(page: Page) {
  let count = 0;
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      r.headers()["next-action"] &&
      isLiveFetch(r.postData())
    )
      count += 1;
  });
  return () => count;
}

/** «Ana también está en esta recepción…» (ReceptionLive.tsx), where this width shows it. */
export const presence = (page: Page) =>
  page.locator("[data-presence]").filter({ visible: true });

/** Live fetches wait at the door until let go; the person's own actions are listed as they leave. */
export async function liveDoor(page: Page) {
  const held: Route[] = [];
  const mine: string[] = [];
  let open = false;
  let heard = () => {};
  const arrived = new Promise<void>((done) => (heard = done));
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (r.method() !== "POST" || !r.headers()["next-action"])
      return route.continue();
    if (isLiveFetch(r.postData())) {
      heard();
      if (!open) {
        held.push(route);
        return;
      }
    } else mine.push(new URL(r.url()).pathname);
    await route.continue().catch(() => {});
  });
  return {
    mine,
    arrived: () => arrived,
    release: async () => {
      open = true;
      for (const r of held.splice(0)) await r.continue().catch(() => {});
    },
  };
}

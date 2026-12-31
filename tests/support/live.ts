import { setTimeout } from "node:timers/promises";
import {
  expect,
  type BrowserContext,
  type Page,
  type Route,
  type WebSocket,
} from "@playwright/test";
import type pg from "pg";

// Realtime kept out of a page, as when it is down: the page shows only what it read, so what is tested is the server's refusal.
export const withoutLive = (page: Page) =>
  page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) =>
    ws.close({ code: 1006 }),
  );

const joined = new WeakMap<Page, Map<WebSocket, Set<string>>>();
/** Follows what each page of a context hears, from before its first address; `hears` waits for it. */
export const followLive = (context: BrowserContext) =>
  context.on("page", (page) => {
    const sockets = new Map<WebSocket, Set<string>>();
    joined.set(page, sockets);
    // Another document: what the last one heard is gone with it.
    page.on("request", (r) => {
      if (r.isNavigationRequest()) sockets.clear();
    });
    page.on("websocket", (ws) => {
      if (!ws.url().includes("/realtime/v1/websocket")) return;
      const topics = new Set<string>();
      sockets.set(ws, topics);
      ws.on("close", () => sockets.delete(ws));
      // Realtime's frames: [join, ref, topic, event, payload].
      const read = (payload: string | Buffer, sent: boolean) => {
        if (typeof payload !== "string") return;
        const [join, ref, topic, event, body] = JSON.parse(payload);
        if (sent && event === "phx_leave") topics.delete(topic);
        else if (event === "phx_reply" && join === ref && body.status === "ok")
          topics.add(topic);
      };
      ws.on("framesent", (f) => read(f.payload, true));
      ws.on("framereceived", (f) => read(f.payload, false));
    });
  });
/** The page is connected and hears this topic: a change made now reaches it at once. However long Realtime takes, the test's own time is the limit. */
export const hears = (page: Page, topic: string) =>
  expect
    .poll(
      () =>
        [...joined.get(page)!.values()].some((topics) =>
          [...topics].some((t) => t.endsWith(topic)),
        ),
      { message: `the page hears ${topic}`, timeout: 0 },
    )
    .toBe(true);

/** The page's first connection to Realtime takes `ms`, as on a busy machine: longer than any assertion waits. */
export async function slowToJoin(page: Page, ms = 6_000) {
  let ready: Promise<unknown> | undefined;
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    const server = ws.connectToServer();
    const open = ready ? Promise.resolve() : (ready = setTimeout(ms));
    ws.onMessage(async (m) => {
      await open;
      server.send(m);
    });
  });
}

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

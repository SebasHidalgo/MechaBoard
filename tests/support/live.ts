import type { Page } from "@playwright/test";

// Realtime kept out of a page, as when it is down: the page shows only what it read, so what is tested is the server's refusal.
export const withoutLive = (page: Page) =>
  page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) =>
    ws.close({ code: 1006 }),
  );

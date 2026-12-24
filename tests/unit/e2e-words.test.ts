import { describe, expect, it } from "vitest";
import { waitShown } from "@/lib/acceptance";
import { leftBehind } from "../support/left-behind";
import { WAIT_SAID } from "../support/wait-said";

// What the e2e specs wait for or let pass, held here with a set clock: each failed on `main` once in a while (F2-L).

describe("the wait for another code, as link-code.spec.ts reads it", () => {
  it("is read at every minute of a day, noon and midnight too", () => {
    const now = Date.parse("2026-12-24T06:00:30Z");
    const unread = Array.from({ length: 24 * 60 }, (_, m) =>
      waitShown(new Date(now + m * 60_000), new Date(now)),
    ).filter((w) => !WAIT_SAID.test(`Puede pedir otro código ${w}`));
    expect(unread).toEqual([]);
  });

  it("is not read in other words", () => {
    for (const words of [
      "Puede pedir otro código a las 12:00.",
      "Puede pedir otro código a las 3:45 p. m. y",
      "Puede pedir otro código hoy.",
    ])
      expect(WAIT_SAID.test(words), words).toBe(false);
  });
});

describe("an error the page leaves behind, as email-code.spec.ts lets it pass", () => {
  const page = {
    here: new URL("http://127.0.0.1:3200/app"),
    supabase: "http://127.0.0.1:25321",
    browser: "webkit",
    otherDevice: false,
  };
  // `main`'s run after #73, word for word: Realtime closes its socket on `pagehide`, still connecting.
  const socket =
    "WebSocket connection to 'ws://127.0.0.1:25321/realtime/v1/websocket?apikey=sb_publishable_x&vsn=2.0.0' failed: WebSocket is closed before the connection is established.";

  it("is Realtime's socket closed as WebKit leaves the page, and nobody else's", () => {
    expect(leftBehind(socket, page)).toBe(true);
    expect(leftBehind(socket, { ...page, browser: "chromium" })).toBe(false);
    expect(leftBehind(socket.replace("25321", "25322"), page)).toBe(false);
    expect(
      leftBehind(
        socket.replace(/WebSocket is closed.*$/, "Unexpected response code."),
        page,
      ),
    ).toBe(false);
  });

  it("is a same-site fetch the navigation cancels", () => {
    const cancelled = (path: string) =>
      leftBehind(
        `Fetch API cannot load http://127.0.0.1:3200${path} due to access control checks.`,
        page,
      );
    expect(cancelled("/app/recibir?_rsc=gDFzpFjUJAxwI7dt")).toBe(true);
    expect(cancelled("/auth/en-vivo")).toBe(true);
    expect(cancelled("/app")).toBe(true);
    expect(cancelled("/app/ajustes")).toBe(false);
    expect(
      leftBehind(
        "Fetch API cannot load http://127.0.0.1:3201/app due to access control checks.",
        page,
      ),
    ).toBe(false);
  });

  it("is Realtime out of another device's reach", () => {
    const far = socket.replace(
      /failed: .*$/,
      "failed: Error in connection establishment: net::ERR_NAME_NOT_RESOLVED",
    );
    expect(leftBehind(far, { ...page, otherDevice: true })).toBe(true);
    expect(leftBehind(far, page)).toBe(false);
  });
});

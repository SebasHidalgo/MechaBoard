type Where = {
  here: URL;
  supabase: string;
  browser: string;
  // The project whose browser cannot reach the stack's Realtime at 127.0.0.1 (playwright.auth.config.ts).
  otherDevice: boolean;
};

/** An error the console keeps because its page was left, not because something broke: only these, only from this origin. */
export function leftBehind(text: string, at: Where) {
  const realtime = `WebSocket connection to '${at.supabase.replace(/^http/, "ws")}/realtime/v1/websocket?`;
  if (text.startsWith(realtime))
    return (
      (at.otherDevice && text.endsWith("net::ERR_NAME_NOT_RESOLVED")) ||
      // Realtime closes its socket on `pagehide`: one still connecting is an error in WebKit's console, and in no other's.
      (at.browser === "webkit" &&
        text.endsWith(
          "WebSocket is closed before the connection is established.",
        ))
    );
  // WebKit logs a same-site fetch that a navigation cancels: a prefetch, live updates' token, or a live update's own POST to the board.
  const url = text.match(/(\S+) due to access control/)?.[1];
  if (!url) return false;
  const [, scheme, where] = url.match(/^(?:(https?:))?\/*(.*)$/) ?? [];
  if (scheme && scheme !== at.here.protocol) return false;
  if (!where.startsWith(`${at.here.host}/`)) return false;
  const path = where.slice(at.here.host.length);
  return (
    path.includes("_rsc=") || path.endsWith("/auth/en-vivo") || path === "/app"
  );
}

"use client";

import { createContext, useContext, useEffect } from "react";
import type { LiveHub } from "./hub";

// Live updates on screen (docs/realtime.md): a signal makes the screen fetch again through the server.
export type Live = {
  hub: () => LiveHub | null;
  refresh: () => void;
  // The same at once: a person's own send waits for no other signal.
  fetchNow: () => void;
  // The page stays as it is until the returned release; a fetch asked for meanwhile runs then.
  hold: () => () => void;
  // When a signal last made the screen fetch: rows that arrive with it are marked.
  refreshedAt: { current: number };
  // Since when a fetch has had no good answer; null once one came.
  waiting: { current: number | null };
  // A deploy since the page loaded: it fetches no more, and a toast asks to reload.
  stale: () => boolean;
};
export const LiveContext = createContext<Live | null>(null);

/** Fetches the page again after a person's own send, as a live signal does: never router.refresh() (docs/realtime.md, "How it works" 4). */
export function useFetchAgain() {
  const live = useContext(LiveContext);
  if (!live) throw new Error("useFetchAgain outside LiveProvider");
  return live.fetchNow;
}

/** While on, the page stays as the person reads it: a live fetch waits until it is off (docs/realtime.md, rule 6). */
export function useLiveHold(on: boolean) {
  const live = useContext(LiveContext);
  useEffect(() => (on && live ? live.hold() : undefined), [live, on]);
}

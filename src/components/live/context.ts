"use client";

import { createContext, useContext, useEffect } from "react";
import type { LiveHub } from "./hub";

// Live updates on screen (docs/realtime.md): a signal makes the screen fetch again through the server.
export type Live = {
  hub: () => LiveHub | null;
  refresh: () => void;
  // The page stays as it is until the returned release; a fetch asked for meanwhile runs then.
  hold: () => () => void;
  // When a signal last made the screen fetch: rows that arrive with it are marked.
  refreshedAt: { current: number };
};
export const LiveContext = createContext<Live | null>(null);

/** While on, the page stays as the person reads it: a live fetch waits until it is off (docs/realtime.md, rule 6). */
export function useLiveHold(on: boolean) {
  const live = useContext(LiveContext);
  useEffect(() => (on && live ? live.hold() : undefined), [live, on]);
}

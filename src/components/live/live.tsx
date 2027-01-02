"use client";

import {
  useLayoutEffect,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { liveRefreshAction } from "@/app/(app)/app/actions";
import { toast } from "@/components/ui/toast";
import { isNetworkFailure, isStaleAction } from "@/lib/stale-action";
import { staleToast } from "@/lib/use-action";
import { topics, type LiveKind } from "@/shared/live";
import { LiveContext, type Live } from "./context";
import { LiveHub, type Heard, type Seen } from "./hub";
import { wholeAnswers } from "./whole-answer";

// Bursts (a vehicle and both its owners) make one refresh; one more if a signal came while it ran.
const SETTLE_MS = 250;
// How long a row that arrived live stays marked, and how soon after a refresh it counts as arrived.
const MARK_MS = 4_000;
const ARRIVAL_MS = 8_000;
// With no connection, how long after each try it asks again.
const RETRY_MS = 10_000;

// A fetch under way, one asked for meanwhile, the dialogs holding the page, the provider gone, a deploy since the page loaded, and the next try of one with no connection.
type Fetching = {
  busy: boolean;
  again: boolean;
  holds: number;
  over: boolean;
  stale: boolean;
  retry: ReturnType<typeof setTimeout> | null;
};

// An action, not router.refresh(): Safari drops a fetch the person leaves, and a dropped refresh loads the page they left.
function fetchAgain(
  s: Fetching,
  at: { current: number },
  waiting: { current: number | null },
) {
  if (s.over || s.stale) return;
  if (s.busy || s.holds > 0) {
    s.again = true;
    return;
  }
  s.busy = true;
  s.again = false;
  if (s.retry) clearTimeout(s.retry);
  s.retry = null;
  at.current = Date.now();
  waiting.current ??= at.current;
  liveRefreshAction(new FormData())
    .then(() => {
      waiting.current = null;
    })
    .catch((e) => {
      if (isNetworkFailure(e) && !s.over)
        s.retry = setTimeout(() => fetchAgain(s, at, waiting), RETRY_MS);
      if (!isStaleAction(e)) return;
      s.stale = true;
      staleToast();
    })
    .finally(() => {
      s.busy = false;
      // With no connection, the retry asks for both.
      if (s.again && !s.retry) fetchAgain(s, at, waiting);
    });
}

export function LiveProvider({
  person,
  shop,
  role,
  roleName,
  since,
  children,
}: {
  person: string;
  shop: string;
  role: string;
  roleName: string;
  since: number;
  children: ReactNode;
}) {
  const hubRef = useRef<LiveHub | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshedAt = useRef(0);
  const waiting = useRef<number | null>(null);
  const state = useRef<Fetching>({
    busy: false,
    again: false,
    holds: 0,
    over: false,
    stale: false,
    retry: null,
  });
  const live = useMemo<Live>(
    () => ({
      hub: () => {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
        if (!url || !key || typeof window === "undefined") return null;
        hubRef.current ??= new LiveHub(url, key, person);
        return hubRef.current;
      },
      refreshedAt,
      waiting,
      stale: () => state.current.stale,
      refresh: () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = null;
          fetchAgain(state.current, refreshedAt, waiting);
        }, SETTLE_MS);
      },
      fetchNow: () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        fetchAgain(state.current, refreshedAt, waiting);
      },
      hold: () => {
        const s = state.current;
        s.holds += 1;
        return () => {
          s.holds -= 1;
          if (s.holds === 0 && s.again) fetchAgain(s, refreshedAt, waiting);
        };
      },
    }),
    [person],
  );
  useEffect(() => {
    const s = state.current;
    s.over = false;
    const own = window.fetch;
    const whole = wholeAnswers(own);
    window.fetch = whole;
    return () => {
      if (window.fetch === whole) window.fetch = own;
      s.over = true;
      if (s.retry) clearTimeout(s.retry);
      if (timer.current) clearTimeout(timer.current);
      hubRef.current?.close();
      hubRef.current = null;
    };
  }, []);
  return (
    <LiveContext value={live}>
      <OwnAccess
        person={person}
        shop={shop}
        role={role}
        roleName={roleName}
        since={since}
      />
      {children}
    </LiveContext>
  );
}

// A role changed or a removal: the screens follow at once; the server already refuses.
function OwnAccess({
  person,
  shop,
  role,
  roleName,
  since,
}: {
  person: string;
  shop: string;
  role: string;
  roleName: string;
  since: number;
}) {
  const live = useContext(LiveContext);
  useLive(topics.person(person), since, () => live?.refresh());
  const was = useRef({ shop, role });
  useEffect(() => {
    if (was.current.shop === shop && was.current.role !== role)
      toast.info(`Su rol en este taller cambió a ${roleName}.`);
    was.current = { shop, role };
  }, [shop, role, roleName]);
  return null;
}

/** Hears a topic while mounted, from since (liveSince(), when the screen's data was read); "rejoined" means fetch again. */
function useLive(
  topic: string | null,
  since: number,
  onHeard: (h: Heard) => void,
) {
  const live = useContext(LiveContext);
  const heard = useEffectEvent(onHeard);
  const from = useRef(since);
  useEffect(() => {
    const hub = live?.hub();
    if (!hub || !topic) return;
    return hub.listen(topic, (h) => heard(h), from.current);
  }, [live, topic]);
}

/** The screen fetches again when its topic signals one of these (any, when none given). */
export function LiveRefresh({
  topic,
  since,
  ids,
  kinds,
}: {
  topic: string | null;
  since: number;
  ids?: string[];
  kinds?: LiveKind[];
}) {
  const live = useContext(LiveContext);
  useLive(topic, since, (h) => {
    if (
      h === "rejoined" ||
      ((!ids || ids.includes(h.id)) && (!kinds || kinds.includes(h.kind)))
    )
      live?.refresh();
  });
  return null;
}

/** The others on a topic and where they are, while this person says where they are. */
export function usePresence(
  topic: string | null,
  person: string,
  step: number,
): Seen[] {
  const live = useContext(LiveContext);
  const [others, setOthers] = useState<Seen[]>([]);
  const first = useRef(step);
  useEffect(() => {
    const hub = live?.hub();
    if (!hub || !topic) return;
    const stop = hub.watch(topic, { p: person, step: first.current }, (o) =>
      setOthers(o),
    );
    return () => {
      stop();
      setOthers([]);
    };
  }, [live, topic, person]);
  useEffect(() => {
    first.current = step;
    if (topic) live?.hub()?.moveTo(topic, { p: person, step });
  }, [live, topic, person, step]);
  return others;
}

/** Marks the rows (data-live-key) that a live refresh brought, in place; a search or a page of the list marks none. */
export function LiveRows({ children }: { children: ReactNode }) {
  const live = useContext(LiveContext);
  const box = useRef<HTMLDivElement>(null);
  const known = useRef<{ keys: Set<string>; at: string } | null>(null);
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const rows = [...root.querySelectorAll<HTMLElement>("[data-live-key]")];
    const at = location.pathname + location.search;
    const was = known.current;
    known.current = { keys: new Set(rows.map((r) => r.dataset.liveKey!)), at };
    const arrived =
      was?.at === at &&
      live !== null &&
      Date.now() - live.refreshedAt.current < ARRIVAL_MS;
    if (!arrived) return;
    for (const row of rows)
      if (!was.keys.has(row.dataset.liveKey!)) {
        row.dataset.liveNew = "";
        setTimeout(() => delete row.dataset.liveNew, MARK_MS);
      }
  });
  return (
    <div ref={box} className="contents">
      {children}
    </div>
  );
}

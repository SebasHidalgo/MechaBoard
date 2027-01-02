import {
  REALTIME_SUBSCRIBE_STATES,
  RealtimeClient,
  type RealtimeChannel,
} from "@supabase/realtime-js";
import { LIVE_EVENT, signalOf, type Signal } from "@/shared/live";

// One socket per tab, one channel per topic however many screens hear it (docs/realtime.md).
export type Heard = Signal | "rejoined";
type Listener = (heard: Heard) => void;
export type Seen = { p: string; step: number };
type Watcher = (others: Seen[]) => void;
type Message = {
  payload?: unknown;
  meta?: { id?: string; replayed?: boolean };
};

type Entry = {
  channel: RealtimeChannel | null;
  listeners: Set<Listener>;
  watchers: Set<Watcher>;
  // Server time the join replays from: the oldest data of the screens that came before it.
  since: number | null;
  opening: boolean;
  // Server time from which this topic heard everything; null until it joins.
  covers: number | null;
  rejoin: boolean;
  joins: number;
  errors: number;
  // A refusal made the screens fetch: once is enough until the topic joins again, a retry's channel too.
  refused: boolean;
  // The next wait before the topic is tried again, and its timer while it waits.
  wait: number;
  retry: ReturnType<typeof setTimeout> | null;
  recent: { at: number; signal: Signal }[];
  // Browser time before which recent no longer holds everything heard.
  trimmed: number;
  seen: Set<string>;
  replayed: number;
  linger: ReturnType<typeof setTimeout> | null;
  tracked: Seen | null;
  lastTrack: number;
  trackTimer: ReturnType<typeof setTimeout> | null;
};

// Realtime allows 5 tracks per 30 s a client; a step changes far less often than that.
const TRACK_EVERY_MS = 6_000;
// The token is fetched again this close to its expiry; the proxy refreshes it within 90 s of it.
const TOKEN_MARGIN_S = 60;
// After this many errors in a row the channel is left, and the topic tried again later.
const MAX_ERRORS = 3;
// The server's answer to a join (app.live_allowed said no): realtime-js keeps its reply as the cause; a closed socket's has a code.
const refusal = (err?: Error) => {
  const c = err?.cause as { reason?: unknown; code?: unknown } | undefined;
  return typeof c?.reason === "string" && c.code === undefined;
};
// A topic that could not join waits this long, then twice as long each time, up to the most.
const RETRY_FIRST_MS = 2_000;
const RETRY_MAX_MS = 5 * 60_000;
// Realtime's default; a replay that fills it may have left older signals out.
const REPLAY_LIMIT = 25;
// A topic stays joined this long after its last screen, so moving between screens keeps it.
const LINGER_MS = 30_000;
// What a topic remembers for a screen that comes later.
const RECENT_MS = 5 * 60_000;
const RECENT_MAX = 100;
const SEEN_MAX = 500;

export class LiveHub {
  private client: RealtimeClient;
  private entries = new Map<string, Entry>();
  // Who asks whether a topic is heard now, and the answer.
  private asking = new Map<string, Set<(up: boolean) => void>>();
  private up = new Set<string>();
  // Topics being left: a new channel for one waits until Realtime has let the old one go.
  private leaving = new Map<string, Promise<unknown>>();
  private token: { value: string; expiresAt: number | null } | null = null;
  private pending: Promise<string | null> | null = null;
  // Server time minus browser time, from the token's answer.
  private skew = 0;
  private closed = false;

  constructor(
    url: string,
    apiKey: string,
    private person: string,
  ) {
    this.client = new RealtimeClient(
      `${url.replace(/^http/, "ws")}/realtime/v1`,
      {
        params: { apikey: apiKey },
        accessToken: () => this.freshToken(),
      },
    );
  }

  private freshToken(): Promise<string | null> {
    const t = this.token;
    const now = (Date.now() + this.skew) / 1000;
    if (t && (t.expiresAt === null || t.expiresAt - now > TOKEN_MARGIN_S))
      return Promise.resolve(t.value);
    const asked = Date.now();
    this.pending ??= fetch("/auth/en-vivo", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (r) => {
        if (!r.ok) return null;
        const body = (await r.json()) as {
          token?: string;
          expiresAt?: number | null;
          now?: number;
        };
        if (!body.token) return null;
        if (typeof body.now === "number")
          this.skew = body.now - (asked + Date.now()) / 2;
        this.token = { value: body.token, expiresAt: body.expiresAt ?? null };
        return body.token;
      })
      .catch(() => this.token?.value ?? null)
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  /** Hears a topic until the returned function is called; since is the server time the screen's data was read. */
  listen(topic: string, listener: Listener, since: number): () => void {
    const e = this.entry(topic);
    if (!e.opening) e.since = Math.min(e.since ?? since, since);
    else this.catchUp(e, listener, since);
    e.listeners.add(listener);
    // A new channel for the topic takes these very sets, so letting go reaches it too.
    const held = e.listeners;
    return () => {
      held.delete(listener);
      this.release(topic, held);
    };
  }

  /** Who else is on a topic, and says where this person is; until the returned function is called. */
  watch(topic: string, me: Seen, watcher: Watcher): () => void {
    const e = this.entry(topic);
    e.watchers.add(watcher);
    this.track(e, me);
    watcher(this.others(e));
    const held = e.listeners;
    return () => {
      e.watchers.delete(watcher);
      const now = this.entries.get(topic);
      if (now?.listeners === held && !now.watchers.size) {
        now.tracked = null;
        if (now.trackTimer) clearTimeout(now.trackTimer);
        void now.channel?.untrack().catch(() => {});
      }
      this.release(topic, held);
    };
  }

  /** Whether a topic is heard, now and at each change, until the returned function is called: a screen that lives by it says when it may be behind. */
  follow(topic: string, asks: (up: boolean) => void): () => void {
    const all = this.asking.get(topic) ?? new Set();
    this.asking.set(topic, all.add(asks));
    asks(this.up.has(topic));
    return () => void all.delete(asks);
  }

  private turn(topic: string, up: boolean) {
    if (this.up.has(topic) === up) return;
    if (up) this.up.add(topic);
    else this.up.delete(topic);
    for (const asks of this.asking.get(topic) ?? []) asks(up);
  }

  /** Where this person is now, on a topic they watch. */
  moveTo(topic: string, me: Seen) {
    const e = this.entries.get(topic);
    if (e?.watchers.size) this.track(e, me);
  }

  close() {
    this.closed = true;
    for (const [, e] of this.entries) {
      if (e.linger) clearTimeout(e.linger);
      if (e.retry) clearTimeout(e.retry);
      if (e.trackTimer) clearTimeout(e.trackTimer);
      if (e.channel) void this.client.removeChannel(e.channel);
    }
    this.entries.clear();
    this.client.disconnect();
  }

  // A screen that comes to a topic already open: what it heard since the screen's data, or a fetch when unsure.
  private catchUp(e: Entry, listener: Listener, since: number) {
    const from = since - this.skew;
    const covered =
      (e.covers ?? e.since) !== null &&
      since >= (e.covers ?? e.since)! &&
      from > e.trimmed;
    const missed = covered
      ? e.recent.filter((r) => r.at >= from).map((r) => r.signal)
      : null;
    queueMicrotask(() => {
      if (!e.listeners.has(listener)) return;
      if (!missed) listener("rejoined");
      else for (const s of missed) listener(s);
    });
  }

  // A topic's entry; from, the one a new channel replaces, whose screens it takes.
  private entry(topic: string, from?: Entry): Entry {
    const found = this.entries.get(topic);
    if (found) {
      if (found.linger) clearTimeout(found.linger);
      found.linger = null;
      return found;
    }
    if (from?.trackTimer) clearTimeout(from.trackTimer);
    const e: Entry = {
      channel: null,
      listeners: from?.listeners ?? new Set(),
      watchers: from?.watchers ?? new Set(),
      // Set by its first screen; one taking another's screens makes them fetch, so it replays nothing.
      since: null,
      opening: false,
      covers: null,
      rejoin: !!from,
      joins: 0,
      errors: 0,
      refused: from?.refused ?? false,
      wait: from?.wait ?? RETRY_FIRST_MS,
      retry: null,
      recent: [],
      trimmed: 0,
      seen: new Set(),
      replayed: 0,
      linger: null,
      tracked: null,
      lastTrack: 0,
      trackTimer: null,
    };
    this.entries.set(topic, e);
    if (from?.tracked) this.track(e, from.tracked);
    const current = () => !this.closed && this.entries.get(topic) === e;
    void this.freshToken().then(async (token) => {
      if (!current()) return;
      // Offline, or no session yet: tried again later; the page still works on reload.
      if (!token) return this.later(topic, e);
      await this.leaving.get(topic);
      if (!current()) return;
      await this.client.setAuth();
      if (current()) this.open(topic, e);
    });
    return e;
  }

  // A new channel after a wait that doubles each time, while a screen still hears the topic; its join makes them fetch.
  private later(topic: string, e: Entry) {
    if (e.retry) return;
    const wait = e.wait;
    e.wait = Math.min(wait * 2, RETRY_MAX_MS);
    e.retry = setTimeout(() => {
      e.retry = null;
      if (this.closed || this.entries.get(topic) !== e) return;
      this.entries.delete(topic);
      if (e.linger) clearTimeout(e.linger);
      // No screen left: the next one opens its own.
      if (e.listeners.size || e.watchers.size) this.entry(topic, e);
    }, wait);
  }

  private open(topic: string, e: Entry) {
    e.opening = true;
    const presence = topic.includes(":reception:");
    const channel = this.client.channel(topic, {
      config: {
        private: true,
        presence: { key: this.person, enabled: presence },
        ...(e.since === null
          ? {}
          : {
              broadcast: { replay: { since: e.since, limit: REPLAY_LIMIT } },
            }),
      },
    });
    e.channel = channel;
    channel.on("broadcast", { event: LIVE_EVENT }, (m: Message) =>
      this.heard(e, m),
    );
    if (presence)
      channel.on("presence", { event: "sync" }, () => {
        const others = this.others(e);
        for (const w of e.watchers) w(others);
      });
    channel.subscribe((status, err) => {
      // One that was replaced says nothing of the topic.
      if (this.entries.get(topic) === e)
        this.turn(topic, status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        e.errors = 0;
        e.refused = false;
        e.wait = RETRY_FIRST_MS;
        e.joins += 1;
        if (e.joins === 1) e.covers = e.since ?? Date.now() + this.skew;
        // Rejoined after a drop, or a new channel for a closed one: what changed meanwhile is fetched.
        if (e.joins > 1 || e.rejoin) {
          e.trimmed = Date.now();
          for (const l of e.listeners) l("rejoined");
        }
        if (e.tracked) this.send(e, e.tracked);
      } else if (status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR) {
        e.errors += 1;
        // Refused (a draft gone as its page opened, or while the channel was down): the screens ask the server, once until it joins again.
        if (!e.refused && refusal(err)) {
          e.refused = true;
          for (const l of e.listeners) l("rejoined");
        }
        // Refused or cut that often: Realtime stops retrying it, and a new channel comes later.
        if (
          e.errors >= MAX_ERRORS &&
          this.entries.get(topic) === e &&
          !e.retry
        ) {
          // The retry first: leaving fires CLOSED at once, which must not open a new channel now.
          this.later(topic, e);
          this.leave(topic, e);
        }
      } else if (
        status === REALTIME_SUBSCRIBE_STATES.CLOSED &&
        this.entries.get(topic) === e &&
        !e.retry &&
        (e.listeners.size || e.watchers.size)
      ) {
        // Closed by the server (an expired token): Realtime has let it go, so a new channel takes its screens.
        this.entries.delete(topic);
        this.entry(topic, e);
      }
    });
  }

  private heard(e: Entry, m: Message) {
    const id = m.meta?.id;
    if (id) {
      if (e.seen.has(id)) return;
      e.seen.add(id);
      if (e.seen.size > SEEN_MAX) e.seen.delete(e.seen.values().next().value!);
    }
    const s = signalOf(m.payload);
    if (!s) return;
    const now = Date.now();
    e.recent.push({ at: now, signal: s });
    while (
      e.recent.length > RECENT_MAX ||
      (e.recent.length && e.recent[0].at < now - RECENT_MS)
    )
      e.trimmed = e.recent.shift()!.at + 1;
    for (const l of e.listeners) l(s);
    if (m.meta?.replayed && ++e.replayed >= REPLAY_LIMIT) {
      e.replayed = 0;
      for (const l of e.listeners) l("rejoined");
    }
  }

  private drop(topic: string, e: Entry) {
    if (this.entries.get(topic) !== e) return;
    this.entries.delete(topic);
    this.turn(topic, false);
    if (e.retry) clearTimeout(e.retry);
    this.leave(topic, e);
  }

  private release(topic: string, held: Set<Listener>) {
    const e = this.entries.get(topic);
    if (!e || e.listeners !== held || e.listeners.size || e.watchers.size)
      return;
    if (e.linger) clearTimeout(e.linger);
    e.linger = setTimeout(() => {
      e.linger = null;
      if (e.listeners.size || e.watchers.size) return;
      this.drop(topic, e);
    }, LINGER_MS);
  }

  private leave(topic: string, e: Entry) {
    if (e.trackTimer) clearTimeout(e.trackTimer);
    const channel = e.channel;
    if (!channel) return;
    const gone = this.client
      .removeChannel(channel)
      .catch(() => {})
      .finally(() => {
        if (this.leaving.get(topic) === gone) this.leaving.delete(topic);
      });
    this.leaving.set(topic, gone);
  }

  private others(e: Entry): Seen[] {
    if (!e.channel) return [];
    const state = e.channel.presenceState<Seen>();
    const seen: Seen[] = [];
    for (const [key, metas] of Object.entries(state)) {
      if (key === this.person) continue;
      const last = metas.at(-1);
      if (last && typeof last.p === "string" && typeof last.step === "number")
        seen.push({ p: last.p, step: last.step });
    }
    return seen;
  }

  private track(e: Entry, me: Seen) {
    e.tracked = me;
    if (e.trackTimer) clearTimeout(e.trackTimer);
    const wait = e.lastTrack + TRACK_EVERY_MS - Date.now();
    if (wait <= 0) this.send(e, me);
    else
      e.trackTimer = setTimeout(() => {
        e.trackTimer = null;
        if (e.tracked) this.send(e, e.tracked);
      }, wait);
  }

  private send(e: Entry, me: Seen) {
    if (e.channel?.state !== "joined") return;
    e.lastTrack = Date.now();
    void e.channel.track({ p: me.p, step: me.step }).catch(() => {});
  }
}

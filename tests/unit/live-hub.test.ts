import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The browser's live hub (docs/realtime.md) against a fake Realtime client: what a screen hears, and when it must fetch again.
type Status = "SUBSCRIBED" | "CHANNEL_ERROR" | "CLOSED" | "TIMED_OUT";
type Message = {
  payload: unknown;
  meta?: { id?: string; replayed?: boolean };
};
class FakeChannel {
  state = "closed";
  status: ((s: Status) => void) | null = null;
  heard: ((m: Message) => void) | null = null;
  subscribed = 0;
  constructor(
    public topic: string,
    public params: { config: Record<string, unknown> },
  ) {}
  on(type: string, _filter: unknown, cb: (m: Message) => void) {
    if (type === "broadcast") this.heard = cb;
    return this;
  }
  subscribe(cb: (s: Status) => void) {
    this.subscribed += 1;
    this.status = cb;
    return this;
  }
  join() {
    this.state = "joined";
    this.status?.("SUBSCRIBED");
  }
  presenceState() {
    return {};
  }
  track() {
    return Promise.resolve("ok");
  }
  untrack() {
    return Promise.resolve("ok");
  }
}
const made: FakeChannel[] = [];
let leaveDone: (() => void) | null = null;
const removed: FakeChannel[] = [];
vi.mock("@supabase/realtime-js", () => ({
  REALTIME_SUBSCRIBE_STATES: {
    SUBSCRIBED: "SUBSCRIBED",
    CHANNEL_ERROR: "CHANNEL_ERROR",
    CLOSED: "CLOSED",
    TIMED_OUT: "TIMED_OUT",
  },
  RealtimeClient: class {
    channel(topic: string, params: { config: Record<string, unknown> }) {
      const c = new FakeChannel(topic, params);
      made.push(c);
      return c;
    }
    setAuth() {
      return Promise.resolve();
    }
    removeChannel(c: FakeChannel) {
      removed.push(c);
      return new Promise((resolve) => {
        leaveDone = () => resolve("ok");
      });
    }
    disconnect() {}
  },
}));

const { LiveHub } = await import("@/components/live/hub");

const SHOP = "11111111-1111-4111-8111-111111111111";
const CUSTOMER = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const topic = `shop:${SHOP}:customers`;
const signal = (id: string, meta: Message["meta"] = {}) => ({
  payload: { kind: "customer", id },
  meta,
});
// The server's clock runs 10 s ahead of the browser's.
const SKEW = 10_000;
const T0 = Date.UTC(2026, 11, 12, 15, 0, 0);

let hub: InstanceType<typeof LiveHub>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(T0);
  made.length = 0;
  removed.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        token: "t",
        expiresAt: T0 / 1000 + 3600,
        now: Date.now() + SKEW,
      }),
    })),
  );
  hub = new LiveHub("http://127.0.0.1:54321", "key", "me");
});
afterEach(() => {
  hub.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("live hub", () => {
  it("joins a topic privately, replaying from the earliest screen's data", async () => {
    hub.listen(topic, () => {}, T0 + SKEW - 5_000);
    hub.listen(topic, () => {}, T0 + SKEW - 8_000);
    await settle();
    expect(made).toHaveLength(1);
    expect(made[0].subscribed).toBe(1);
    expect(made[0].params.config).toMatchObject({
      private: true,
      broadcast: { replay: { since: T0 + SKEW - 8_000, limit: 25 } },
    });
  });

  it("hears each message once, however often Realtime sends it", async () => {
    const heard: unknown[] = [];
    hub.listen(topic, (h) => heard.push(h), T0 + SKEW);
    await settle();
    made[0].join();
    made[0].heard!(signal(CUSTOMER, { id: "m1", replayed: true }));
    made[0].heard!(signal(CUSTOMER, { id: "m1", replayed: true }));
    made[0].heard!(signal(OTHER, { id: "m2" }));
    made[0].heard!({ payload: { kind: "customer", name: "Marta" } });
    expect(heard).toEqual([
      { kind: "customer", id: CUSTOMER },
      { kind: "customer", id: OTHER },
    ]);
  });

  it("gives a screen that comes later what the topic heard since its data", async () => {
    hub.listen(topic, () => {}, T0 + SKEW);
    await settle();
    made[0].join();
    made[0].heard!(signal(OTHER, { id: "m1" }));
    vi.advanceTimersByTime(4_000);
    made[0].heard!(signal(CUSTOMER, { id: "m2" }));
    vi.advanceTimersByTime(1_000);
    const heard: unknown[] = [];
    hub.listen(topic, (h) => heard.push(h), T0 + SKEW + 2_000);
    await settle();
    expect(heard).toEqual([{ kind: "customer", id: CUSTOMER }]);
    expect(made).toHaveLength(1);
  });

  it("makes a screen fetch again when its data is older than what the topic covers", async () => {
    hub.listen(topic, () => {}, T0 + SKEW);
    await settle();
    made[0].join();
    const heard: unknown[] = [];
    hub.listen(topic, (h) => heard.push(h), T0 + SKEW - 60_000);
    await settle();
    expect(heard).toEqual(["rejoined"]);
  });

  it("keeps a topic a while after its last screen, and joins again only once it has left", async () => {
    const stop = hub.listen(topic, () => {}, T0 + SKEW);
    await settle();
    made[0].join();
    stop();
    vi.advanceTimersByTime(20_000);
    const again = hub.listen(topic, () => {}, T0 + SKEW + 20_000);
    await settle();
    expect(made).toHaveLength(1);
    again();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(removed).toEqual([made[0]]);
    // A screen that comes while the leave is under way gets a channel of its own once it is done.
    hub.listen(topic, () => {}, Date.now() + SKEW);
    await settle();
    expect(made).toHaveLength(1);
    leaveDone!();
    await settle();
    expect(made).toHaveLength(2);
    expect(made[1].subscribed).toBe(1);
  });

  it("makes every screen fetch again after a rejoin, and after a replay too long to trust", async () => {
    const heard: unknown[] = [];
    hub.listen(topic, (h) => heard.push(h), T0 + SKEW);
    await settle();
    made[0].join();
    made[0].join();
    expect(heard).toEqual(["rejoined"]);
    heard.length = 0;
    for (let i = 0; i < 25; i += 1)
      made[0].heard!(signal(OTHER, { id: `r${i}`, replayed: true }));
    expect(heard.at(-1)).toBe("rejoined");
  });

  it("opens a new channel when the server closes one, and its join fetches again", async () => {
    const heard: unknown[] = [];
    hub.listen(topic, (h) => heard.push(h), T0 + SKEW);
    await settle();
    made[0].join();
    made[0].status!("CLOSED");
    await settle();
    expect(made).toHaveLength(2);
    made[1].join();
    expect(heard).toEqual(["rejoined"]);
  });

  it("joins nothing without a session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => ({}) })),
    );
    const alone = new LiveHub("http://127.0.0.1:54321", "key", "me");
    alone.listen(topic, () => {}, T0);
    await settle();
    expect(made.every((c) => c.subscribed === 0)).toBe(true);
    alone.close();
  });
});

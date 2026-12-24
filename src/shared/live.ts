// Live updates' topics and signals (docs/realtime.md); app.live_allowed holds the same rule.
export const LIVE_EVENT = "changed";

export type LiveKind =
  | "access"
  | "customer"
  | "vehicle"
  | "reception"
  | "draft"
  | "member"
  | "invitation"
  | "shop"
  | "profile";
export type Signal = { kind: LiveKind; id: string };

const KINDS = new Set<string>([
  "access",
  "customer",
  "vehicle",
  "reception",
  "draft",
  "member",
  "invitation",
  "shop",
  "profile",
]);
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A message's payload as a signal, or null: anything else is ignored. */
export function signalOf(payload: unknown): Signal | null {
  const p = payload as Partial<Record<string, unknown>> | null;
  if (!p || typeof p.kind !== "string" || typeof p.id !== "string") return null;
  return KINDS.has(p.kind) && ID.test(p.id)
    ? { kind: p.kind as LiveKind, id: p.id }
    : null;
}

export const topics = {
  person: (person: string) => `person:${person}`,
  receptions: (shop: string) => `shop:${shop}:receptions`,
  reception: (shop: string, reception: string) =>
    `shop:${shop}:reception:${reception}`,
  customers: (shop: string) => `shop:${shop}:customers`,
  team: (shop: string) => `shop:${shop}:team`,
};

// A change whose transaction began a little before the screen's read still counts as after it.
const READ_MARGIN_MS = 2_000;

/** When a screen's data was read, for its live topics: call it in a dynamic server component, before the reads. */
export function liveSince(): number {
  return Date.now() - READ_MARGIN_MS;
}

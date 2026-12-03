import "server-only";
import { createHmac } from "node:crypto";
import { fakeBoundary } from "@/server/email/boundary";

// Vercel sets x-forwarded-for itself; the raw IP is hashed and never kept.
export const clientIp = (h: Headers) =>
  h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
  h.get("x-real-ip") ||
  "unknown";

// Keyed with IP_HASH_SALT: the same input gives the same hash, and nothing leads back without the key.
function keyedHash(text: string) {
  // e2e uses a known salt so tests can find their own requests in the fake log.
  const salt = fakeBoundary() ? "e2e-salt" : process.env.IP_HASH_SALT;
  if (!salt) throw new Error("IP_HASH_SALT is not set");
  return createHmac("sha256", salt).update(text).digest("hex");
}

export const hashIp = (ip: string) => keyedHash(ip);
// Prefixed, so an address never hashes like an IP.
export const hashEmail = (email: string) =>
  keyedHash(`email:${email.trim().toLowerCase()}`);

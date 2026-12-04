import "server-only";
import { createHmac } from "node:crypto";
import { isIPv6 } from "node:net";
import { fakeBoundary } from "@/server/email/boundary";

// Vercel sets x-forwarded-for itself; the raw IP is hashed and never kept.
export const clientIp = (h: Headers) =>
  h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
  h.get("x-real-ip") ||
  "unknown";

// Off Vercel only, where the salt is optional (docs/environment.md): a developer's machine signs in without one.
const DEV_SALT = "local-dev-salt";

function secret() {
  // e2e uses a known salt so tests can find their own requests in the fake log.
  const salt = fakeBoundary()
    ? "e2e-salt"
    : process.env.IP_HASH_SALT || (process.env.VERCEL_ENV ? "" : DEV_SALT);
  if (!salt) throw new Error("IP_HASH_SALT is not set");
  return salt;
}

// Keyed with IP_HASH_SALT: the same input gives the same hash, and nothing leads back without the key.
const keyedHash = (text: string) =>
  createHmac("sha256", secret()).update(text).digest("hex");

// A 32-byte key of its own for each use, from the same secret: no hash doubles as a key.
export const serverKey = (use: string) =>
  createHmac("sha256", secret()).update(`key:${use}`).digest();

// One person's network: an IPv6 address by its /64 (a whole home or phone line), an IPv4 one whole.
function network(ip: string) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1];
  if (!isIPv6(ip)) return ip;
  const [head, tail] = ip.split("::");
  const front = head ? head.split(":") : [];
  const back = tail === undefined ? [] : tail ? tail.split(":") : [];
  const gap =
    tail === undefined ? [] : Array(8 - front.length - back.length).fill("0");
  const groups = [...front, ...gap, ...back].slice(0, 4);
  return `${groups.map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

export const hashIp = (ip: string) => keyedHash(network(ip));
// Prefixed, so an address never hashes like an IP.
export const hashEmail = (email: string) =>
  keyedHash(`email:${email.trim().toLowerCase()}`);

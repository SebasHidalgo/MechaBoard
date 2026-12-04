import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { serverKey } from "@/server/ip";

// AES-GCM under a key of each use's own: what a cookie carries, the browser can neither read nor change.
export function seal(use: string, text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", serverKey(use), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

// Throws on anything this server did not seal for that use.
export function unseal(use: string, value: string) {
  const raw = Buffer.from(value, "base64url");
  const d = createDecipheriv(
    "aes-256-gcm",
    serverKey(use),
    raw.subarray(0, 12),
  );
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString(
    "utf8",
  );
}

// TLS for every database but this machine's own: Supabase's roots and the host name (docs/deploy.md §5).
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkServerIdentity } from "node:tls";
import { TLS_PARAMS, isLocalUrl, weakerTls } from "./env.mjs";
import { SUPABASE_CA } from "./supabase-ca.mjs";

/** A hosted address without its TLS words; one asking for less than verify-full is refused. */
function hostedAddress(/** @type {string} */ url) {
  const u = new URL(url);
  const asked = weakerTls(url);
  if (asked)
    throw new Error(
      `${u.hostname} is reached only over TLS that verifies Supabase's certificate and the host name, and its address asks for ${asked}: leave its TLS settings out, or use sslmode=verify-full (docs/deploy.md §5).`,
    );
  for (const p of TLS_PARAMS) u.searchParams.delete(p);
  return u;
}

/**
 * node-postgres settings: none on this machine; verify-full against Supabase's roots for any other host.
 * @param {string} url
 * @param {{ onVerified?: (host: string, cert: import("node:tls").PeerCertificate) => void }} [options]
 */
export function pgSettings(url, { onVerified } = {}) {
  if (isLocalUrl(url)) return { connectionString: url };
  /** @type {import("node:tls").ConnectionOptions} */
  const ssl = { ca: SUPABASE_CA, rejectUnauthorized: true };
  if (onVerified)
    ssl.checkServerIdentity = (host, cert) => {
      const refused = checkServerIdentity(host, cert);
      if (!refused) onVerified(host, cert);
      return refused;
    };
  return { connectionString: hostedAddress(url).toString(), ssl };
}

/** Prisma's address for its CLI: the same, in its schema engine's words (strict checks the chain and host). */
export function prismaUrl(/** @type {string | undefined} */ url) {
  if (!url || isLocalUrl(url)) return url;
  const u = hostedAddress(url);
  u.searchParams.set("sslmode", "require");
  u.searchParams.set("sslaccept", "strict");
  u.searchParams.set("sslcert", caFile());
  return u.toString();
}

// The engine reads its root from a file: the bundle, written once per content.
function caFile() {
  const hash = createHash("sha256").update(SUPABASE_CA).digest("hex");
  const file = join(
    tmpdir(),
    `mechaboard-supabase-ca-${hash.slice(0, 12)}.pem`,
  );
  if (!existsSync(file)) writeFileSync(file, SUPABASE_CA);
  return file;
}

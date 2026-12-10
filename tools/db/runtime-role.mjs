// The app's login role; the database only ever gets its password's SCRAM verifier (docs/deploy.md §2.5).
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { isLocalUrl } from "../../src/lib/env.mjs";

export const RUNTIME_ROLE = "mechaboard_runtime";
// Local only, like the local stack's own postgres:postgres.
const LOCAL_PASSWORD = "mechaboard-runtime-local";

/** The same local server and database as `ownerUrl`, logged in as the runtime role. */
export function localRuntimeUrl(/** @type {string} */ ownerUrl) {
  if (!isLocalUrl(ownerUrl))
    throw new Error(
      "The runtime role's fixed password is for a local database only.",
    );
  const url = new URL(ownerUrl);
  url.username = RUNTIME_ROLE;
  url.password = LOCAL_PASSWORD;
  return url.toString();
}

/** A new random password: 43 URL-safe characters, nothing to percent-encode. */
export const newRuntimePassword = () => randomBytes(32).toString("base64url");

/** What Postgres stores of a password (RFC 7677): it checks a login but cannot log in. @param {string} password @param {Buffer} [salt] */
export function scramVerifier(
  password,
  salt = randomBytes(16),
  iterations = 4096,
) {
  const salted = pbkdf2Sync(
    password.normalize("NFKC"),
    salt,
    iterations,
    32,
    "sha256",
  );
  const hmac = (/** @type {string} */ text) =>
    createHmac("sha256", salted).update(text).digest();
  const stored = createHash("sha256").update(hmac("Client Key")).digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${stored.toString("base64")}:${hmac("Server Key").toString("base64")}`;
}

/** @param {Pick<import("pg").ClientBase, "query">} db connected as the database's owner @param {string} password */
export async function setRuntimePassword(db, password) {
  const verifier = scramVerifier(password);
  // Base64 and SCRAM's own $ and : only: nothing to quote. ALTER ROLE takes no parameters.
  if (
    !/^SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(
      verifier,
    )
  )
    throw new Error("Unexpected SCRAM verifier.");
  await db.query(`ALTER ROLE ${RUNTIME_ROLE} PASSWORD '${verifier}'`);
}

/** Local databases only. @param {Pick<import("pg").ClientBase, "query">} db connected as the database's owner @param {string} url that connection's address */
export async function setLocalRuntimePassword(db, url) {
  localRuntimeUrl(url);
  await setRuntimePassword(db, LOCAL_PASSWORD);
}

/** The app's DATABASE_URL on the transaction pooler, from DIRECT_URL on the session pooler; else null. @param {string} directUrl @param {string} ref @param {string} password */
export function pooledRuntimeUrl(directUrl, ref, password) {
  const direct = new URL(directUrl);
  if (!direct.hostname.endsWith(".pooler.supabase.com")) return null;
  return `postgresql://${RUNTIME_ROLE}.${ref}:${password}@${direct.hostname}:6543${direct.pathname}?sslmode=verify-full`;
}

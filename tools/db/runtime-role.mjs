// The role the running app logs in as (docs/tenancy.md, "Contexts"). Its password is the only thing
// that differs per database: a fixed one on the local stack and the test database, set here; on the
// hosted project, a random one the hosted deploy generates (docs/deploy.md §5).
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

/**
 * Gives the runtime role its fixed local password, on a local database only.
 * @param {import("pg").ClientBase} db connected as the database's owner
 * @param {string} url that connection's address
 */
export async function setLocalRuntimePassword(db, url) {
  localRuntimeUrl(url);
  await db.query(`ALTER ROLE ${RUNTIME_ROLE} PASSWORD '${LOCAL_PASSWORD}'`);
}

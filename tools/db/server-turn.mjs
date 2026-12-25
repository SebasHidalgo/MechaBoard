import pg from "pg";

const KEY = "mechaboard: what every database on this server shares";

/** Waits its turn on a test server: `alone` to change what its databases share (roles, their passwords, the list of databases), else beside the others. Returns what ends it. */
export async function serverTurn(
  /** @type {string} */ url,
  /** @type {boolean} */ alone,
  patience = "15min",
) {
  // An advisory lock is one database's: every suite asks for it in the same one.
  const at = new URL(url);
  at.pathname = "/postgres";
  const c = new pg.Client({ connectionString: at.toString() });
  await c.connect();
  try {
    await c.query("SELECT set_config('lock_timeout', $1, false)", [patience]);
    await c.query(
      `SELECT pg_advisory_lock${alone ? "" : "_shared"}(hashtext($1))`,
      [KEY],
    );
  } catch (e) {
    await c.end();
    throw e;
  }
  return () => c.end();
}

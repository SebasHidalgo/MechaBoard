// The test database is used only once it answers: Docker can call a container running with no
// port published or no Postgres behind it (a start that failed halfway).
import pg from "pg";

// True once SELECT 1 runs within `ms`; the server's own error (a wrong password) stops the run, and only no answer or 57P03 means wait.
/**
 * @param {string} url
 * @param {number} ms
 * @param {new (config: { connectionString: string, connectionTimeoutMillis: number }) =>
 *   { connect(): Promise<unknown>, query(sql: string): Promise<unknown>, end(): Promise<unknown> }} [Client]
 */
export async function answers(url, ms, Client = pg.Client) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const c = new Client({
      connectionString: url,
      connectionTimeoutMillis: 2000,
    });
    try {
      await c.connect();
      await c.query("SELECT 1");
      return true;
    } catch (e) {
      if (e instanceof pg.DatabaseError && e.code !== "57P03") throw e;
      await new Promise((r) => setTimeout(r, 500));
    } finally {
      await c.end().catch(() => {});
    }
  }
  return false;
}

/**
 * @param {{ answers: () => Promise<boolean>, recreate: () => Promise<void> }} deps
 * @param {{ canRecreate: boolean, where: string }} options
 */
export async function ensureAnswering(deps, { canRecreate, where }) {
  if (await deps.answers()) return;
  if (!canRecreate)
    throw new Error(
      `The test database does not answer on ${where}. Check that the Postgres service is up.`,
    );
  console.log(
    `The test database does not answer on ${where}; recreating its container.`,
  );
  await deps.recreate();
  if (await deps.answers()) return;
  throw new Error(
    `The test database does not answer on ${where}, even after its container was recreated. Check Docker Desktop (docker ps) and run again.`,
  );
}

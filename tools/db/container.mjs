// The test database is used only once it answers: Docker can call a container running with no
// port published or no Postgres behind it (a start that failed halfway).
import pg from "pg";

// Answers when a connection runs SELECT 1 within `ms`; a half-open port never hangs it. A server
// that answers with an error of its own (a wrong password, a missing database) is up: that error
// stops the run as it is. Only no answer, or a server still starting (57P03), means wait.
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
      const code = /** @type {{ code?: string }} */ (e)?.code;
      if (code && /^[0-9A-Z]{5}$/.test(code) && code !== "57P03") throw e;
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

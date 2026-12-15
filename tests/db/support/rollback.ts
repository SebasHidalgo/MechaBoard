import type pg from "pg";

// Ends a test's transaction without hiding why it failed: a ROLLBACK that fails drops the connection instead.
export const rollback = (c: pg.PoolClient) =>
  c.query("ROLLBACK").then(
    () => c.release(),
    (e: Error) => c.release(e),
  );

// The test database is used only once it answers: Docker can call a container running with no
// port published or no Postgres behind it (a start that failed halfway).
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

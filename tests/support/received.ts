import type pg from "pg";

// A reception received as the database's owner, as the counter's acceptance writes it (F2-H); the owner is no member, so its staff is named.
export const RECEIVED =
  "status = 'received', promised_at = now() + interval '1 day', accepted_by = 'Ana Ñ Acepta', terms_version = '1.0', terms_text = 'El cliente revisó y está de acuerdo.', accepted_staff_id = gen_random_uuid()";
// The customer's step first: the guard asks it before any later step, receiving's too.
export const TO_CUSTOMER = "step = greatest(step, 2)";
// Steps 3, 4 and 6 answered where still blank (R8, F2-H3): a report, each reading's «none», «No deja nada».
export const ANSWERED =
  "reported = coalesce(reported, 'Ruido al frenar.'), odometer_unreadable = odometer_unreadable OR odometer_km IS NULL, fuel_unreadable = fuel_unreadable OR fuel IS NULL, belongings = coalesce(belongings, '[]')";

/** Receives the rows `where` names as the database's owner: the customer's step and the required answers, then the acceptance. */
export async function receiveAsOwner(
  db: pg.Pool | pg.PoolClient,
  where: string,
  params: unknown[],
  { set = "", returning = "id" } = {},
) {
  await db.query(
    `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED} WHERE ${where}`,
    params,
  );
  return db.query(
    `UPDATE receptions SET ${set ? `${set}, ` : ""}${RECEIVED} WHERE ${where} RETURNING ${returning}`,
    params,
  );
}

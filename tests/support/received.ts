import type pg from "pg";

// A reception received as the database's owner, as the counter's acceptance writes it (F2-H); the owner is no member, so its staff is named.
export const RECEIVED =
  "status = 'received', promised_at = now() + interval '1 day', accepted_by = 'Ana Ñ Acepta', terms_version = '1.0', terms_text = 'El cliente revisó y está de acuerdo.', accepted_staff_id = gen_random_uuid()";
// The customer's step first: the guard asks it before any later step, receiving's too.
export const TO_CUSTOMER = "step = greatest(step, 2)";

/** Receives the rows `where` names as the database's owner: the customer's step, then the acceptance. */
export async function receiveAsOwner(
  db: pg.Pool | pg.PoolClient,
  where: string,
  params: unknown[],
  { set = "", returning = "id" } = {},
) {
  await db.query(`UPDATE receptions SET ${TO_CUSTOMER} WHERE ${where}`, params);
  return db.query(
    `UPDATE receptions SET ${set ? `${set}, ` : ""}${RECEIVED} WHERE ${where} RETURNING ${returning}`,
    params,
  );
}

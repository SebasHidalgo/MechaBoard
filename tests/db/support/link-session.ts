import { randomBytes } from "node:crypto";
import { as, hash, owner } from "./contexts";

// A customer's session on their link (F2-J4), as «Enviarme el código» and «Confirmar» start one, without the email.

export const ipHash = () => randomBytes(16).toString("hex");
export const codeHash = () => randomBytes(32).toString("hex");

// The link's codes moved an hour back: the next one is not held by the minute nor the hour.
export const codesAged = (token: string) =>
  owner.query(
    `UPDATE link_codes k SET created_at = k.created_at - interval '1 hour', expires_at = k.expires_at - interval '1 hour'
     FROM reception_links l WHERE l.token_hash = $1 AND k.shop_id = l.shop_id AND k.link_id = l.id`,
    [hash(token)],
  );

// A code the database keeps for the link, by its hash: "enviado", or why none.
export async function codeFor(token: string, code = codeHash(), ip = ipHash()) {
  const rows = await as(
    "app_guest",
    {},
    "SELECT * FROM app.link_code_new($1, $2, $3)",
    [hash(token), ip, code],
  );
  if (typeof rows === "string") throw new Error(rows);
  return { code, answer: rows[0]?.answer as string | undefined, row: rows[0] };
}

export async function checked(
  token: string,
  code: string,
  session = randomBytes(32).toString("base64url"),
  ip = ipHash(),
  { remember = false, current = "" } = {},
) {
  const rows = await as(
    "app_guest",
    {},
    "SELECT app.link_code_check($1, $2, $3, $4, $5, $6) AS answer",
    [hash(token), ip, code, hash(session), remember, hash(current)],
  );
  if (typeof rows === "string") return rows;
  return rows[0].answer as string | null;
}

/** A live session's token on the link: a new code, confirmed; remembered for 7 days, or in the place of this browser's `current` one, when said. */
export async function sessionOn(
  token: string,
  on: { remember?: boolean; current?: string } = {},
) {
  await codesAged(token);
  const { code, answer } = await codeFor(token);
  if (answer !== "enviado") throw new Error(`no code: ${answer}`);
  const session = randomBytes(32).toString("base64url");
  const ok = await checked(token, code, session, ipHash(), on);
  if (ok !== "ok" && ok !== "recordado") throw new Error(`no session: ${ok}`);
  return session;
}

/** A session begun that long ago, its end moved with it. */
export const sessionAged = (session: string, by: string) =>
  owner.query(
    `UPDATE link_sessions SET created_at = created_at - $2::interval, expires_at = expires_at - $2::interval
     WHERE token_hash = $1`,
    [hash(session), by],
  );

/** So many wrong codes in a row, three to a code; their answers. */
export async function wrongCodes(token: string, times: number) {
  const answers: (string | null)[] = [];
  for (let i = 0; i < times; i++) {
    if (i % 3 === 0) {
      await codesAged(token);
      const { answer } = await codeFor(token);
      if (answer !== "enviado") throw new Error(`no code: ${answer}`);
    }
    answers.push(await checked(token, "f".repeat(64)));
  }
  return answers;
}

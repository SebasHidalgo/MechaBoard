import "server-only";
import { createHash } from "node:crypto";
import { linkTriesSince } from "@/server/db";

// A customer's link's tokens (docs/f2.md, R10): the link's and its session's, kept only as hashes; tried at a limited pace.

/** Guillermo's default, changeable: links tried and not found in an hour from one IP (app.link_tries_per_ip). @internal */
export const RECEIPT_TRIES_PER_IP = 30;
const HOUR = 3_600_000;
const TOKEN = /^[\w-]{43}$/;

export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

// Any text is a try: one not shaped like a token is counted, never found.
export const linkHashOf = (token: string) =>
  hashToken(TOKEN.test(token) ? token : `!${token}`);

// A session's cookie, shaped like a token or none: none opens nothing.
export const sessionHashOf = (session: string | undefined) =>
  hashToken(session && TOKEN.test(session) ? session : "!");

// The server's count first, as the database's own: past the limit every link gets the same answer, found or not.
export async function overLimit(ipHash: string) {
  return (
    (await linkTriesSince(ipHash, new Date(Date.now() - HOUR))) >=
    RECEIPT_TRIES_PER_IP
  );
}

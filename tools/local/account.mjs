// pnpm local:account <email> "<name>": an account with a name on the local stack, which /entrar then sends codes to (README).
import pg from "pg";
import { stackEnv } from "../auth/stack-env.mjs";
import { addAccount } from "./accounts.mjs";

const [email, name] = process.argv.slice(2).map((a) => a?.trim());
if (!/^[^@\s]+@[^@\s]+$/.test(email ?? "") || !name) {
  console.error('Usage: pnpm local:account <email> "<name>"');
  process.exit(1);
}
const url = stackEnv().DIRECT_URL;
if (!/^postgresql:\/\/[^@]+@127\.0\.0\.1:/.test(url))
  throw new Error("local:account writes to the local stack only.");
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  await addAccount(db, email, name);
} finally {
  await db.end();
}
console.log(
  `${email.toLowerCase()} has an account with a name: sign in at /entrar.`,
);

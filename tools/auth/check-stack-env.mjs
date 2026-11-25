// Runs before the auth e2e dev server, with its env: every value must come from the local stack,
// so nothing falls through to the hosted values in .env.local.
const keys = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "DATABASE_URL",
  "DIRECT_URL",
];
const bad = keys.filter((k) => {
  const v = process.env[k];
  if (!v) return true;
  return k.endsWith("_KEY") ? false : new URL(v).hostname !== "127.0.0.1";
});
if (bad.length) {
  console.error(
    `The local Supabase stack is not running or not on 127.0.0.1 (${bad.join(", ")}). Run node tools/auth/local-stack.mjs first.`,
  );
  process.exit(1);
}

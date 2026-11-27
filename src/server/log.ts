import "server-only";
// One JSON line per step, for the server terminal (pnpm start) and Vercel's logs. Never personal
// data: no emails, names or ids; hosts, booleans, counts and reasons only.
type Detail = Record<string, string | number | boolean | undefined>;

export function logStep(event: string, detail: Detail = {}) {
  console.info(JSON.stringify({ event, ...detail }));
}

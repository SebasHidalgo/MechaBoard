// Never the request's Host header, which the sender controls.
export function appUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  if (env.APP_URL) return new URL(env.APP_URL).origin;
  if (env.VERCEL_ENV === "preview" && env.VERCEL_BRANCH_URL)
    return `https://${env.VERCEL_BRANCH_URL}`;
  return "http://localhost:3000";
}

import { expect, test } from "@playwright/test";

// Cookies are per host, not per port: a session another Supabase project left on this host (the dev
// server once used the hosted project) goes on the first page through the proxy, so a server
// action's headers never pass Node's 16 KB limit (431). Host-only, as Supabase writes them.
test("another Supabase project's session cookies go on the first sign-in page", async ({
  page,
  context,
  baseURL,
}) => {
  const url = baseURL!;
  await context.addCookies([
    ...[0, 1, 2].map((i) => ({
      name: `sb-abcdefghijklmnopqrst-auth-token.${i}`,
      value: `base64-${"a".repeat(3000)}`,
      url,
    })),
    {
      name: "sb-abcdefghijklmnopqrst-auth-token-code-verifier",
      value: "x",
      url,
    },
    { name: "another-app", value: "1", url },
  ]);
  await page.goto("/entrar");
  const names = (await context.cookies()).map((c) => c.name);
  expect(names.filter((n) => n.startsWith("sb-abcdefghijklmnopqrst"))).toEqual(
    [],
  );
  expect(names).toContain("another-app");
});

// The landing page, where the pilot form posts, cleans up too.
test("another Supabase project's session cookies go on the landing page too", async ({
  page,
  context,
  baseURL,
}) => {
  const url = baseURL!;
  await context.addCookies([
    { name: "sb-abcdefghijklmnopqrst-auth-token.0", value: "x", url },
    { name: "another-app", value: "1", url },
  ]);
  await page.goto("/");
  const names = (await context.cookies()).map((c) => c.name);
  expect(names).not.toContain("sb-abcdefghijklmnopqrst-auth-token.0");
  expect(names).toContain("another-app");
});

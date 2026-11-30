import { expect, test } from "@playwright/test";

// Leftover cookies can pass Node's 16 KB header limit (README, 431); host-only, like Supabase's.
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

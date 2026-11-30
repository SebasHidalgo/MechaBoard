import { expect, test } from "@playwright/test";
import { signUp } from "../support/auth";

// Next drops Max-Age=0 copying the proxy's cookies, so the proxy deletes chunks with a past expiry.
test("a refreshed session leaves no empty chunk behind", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(
    page,
    `fragmento+${Date.now()}@mechaboard.test`,
    "Persona Fragmentos",
  );
  await expect(page).toHaveURL(/\/crear-taller/);
  const url = page.url();
  const context = page.context();
  const all = await context.cookies(url);
  const session = all.filter((c) =>
    /^sb-[^-]+-auth-token(\.\d+)?$/.test(c.name),
  );
  expect(session.length).toBeGreaterThan(0);
  const key = session[0].name.replace(/\.\d+$/, "");
  // The session as @supabase/ssr stores it ("base64-" and the JSON), in one cookie.
  const value = session
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => c.value)
    .join("");
  const json = JSON.parse(
    Buffer.from(value.replace(/^base64-/, ""), "base64url").toString("utf8"),
  ) as { expires_at: number };
  // Already expired, so the next request refreshes it; and a chunk left from a longer session.
  json.expires_at = Math.floor(Date.now() / 1000) - 60;
  const expired = `base64-${Buffer.from(JSON.stringify(json)).toString("base64url")}`;
  expect(expired.length).toBeLessThan(3180);
  await context.clearCookies({ name: new RegExp(`^${key}`) });
  await context.addCookies([
    { name: key, value: expired, url },
    { name: `${key}.1`, value: "left-over", url },
  ]);

  await page.goto("/crear-taller");
  await expect(page).toHaveURL(/\/crear-taller/);
  const after = (await context.cookies(url)).filter((c) =>
    c.name.startsWith(key),
  );
  expect(after.map((c) => c.name)).toEqual([key]);
  expect(after[0].value).not.toBe(expired);
});

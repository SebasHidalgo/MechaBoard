import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";

// The account menu is a native disclosure (details/summary): it opens without scripts; scripts only add Escape, a click outside and focus (docs/forms.md).
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

// A named person with a shop, written directly: the menu is the layout's, any shop page shows it.
async function personWithShop(tag: string) {
  const email = `menu-${tag}+${Date.now()}@mechaboard.test`;
  await createAccount(email);
  await named(email, "Menú Ñandú");
  const {
    rows: [{ id }],
  } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  await shopWithOwner(id, {
    name: `Taller Menú ${tag}`,
    canton: "103",
    phone: "2222-3333",
  });
  return email;
}

test("without scripts, the menu opens and each entry works", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, await personWithShop("sin"));
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app");
  const trigger = page.getByLabel(/Su cuenta/);
  const profile = page.getByRole("link", { name: "Mi perfil" });
  await expect(profile).toBeHidden();
  await trigger.click();
  await expect(profile).toBeVisible();
  await profile.click();
  await expect(page).toHaveURL(/\/app\/perfil$/);
  await trigger.click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
});

test("with scripts: Escape closes and gives the avatar back its focus; a click outside closes; leaving by Tab closes", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, await personWithShop("con"));
  await page.goto("/app");
  const trigger = page.getByLabel(/Su cuenta/);
  const profile = page.getByRole("link", { name: "Mi perfil" });
  // The disclosure's own state, which screen readers announce on the summary.
  const menu = page.locator("details", { has: trigger });
  await expect(menu).toHaveJSProperty("open", false);
  await trigger.click();
  await expect(profile).toBeVisible();
  await expect(menu).toHaveJSProperty("open", true);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveJSProperty("open", false);
  await expect(profile).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(profile).toBeVisible();
  // A tap on the page's bottom left: outside the panel at every width.
  const size = page.viewportSize()!;
  await page.mouse.click(8, size.height - 8);
  await expect(profile).toBeHidden();

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(profile).toBeVisible();
  // Into the panel, through its two entries, and out.
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(profile).toBeHidden();
});

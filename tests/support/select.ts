import type { Locator, Page } from "@playwright/test";

// Its skin, once the scripts run: before them the browser's own select is the combobox.
export const skin = (scope: Page | Locator, field: string | RegExp) =>
  scope
    .getByRole("combobox", { name: field, exact: typeof field === "string" })
    .and(scope.locator(":not(select)"));

// The one select (docs/forms.md, "One select"): opened by a tap, an option tapped by its name.
export async function choose(
  scope: Page | Locator,
  field: string | RegExp,
  option: string | RegExp,
) {
  const exact = typeof field === "string";
  await skin(scope, field).click();
  const page = "goto" in scope ? scope : scope.page();
  await page
    .getByRole("listbox", { name: field, exact })
    .getByRole("option", { name: option, exact: typeof option === "string" })
    .click();
}

// What the form sends: the native select under the skin.
export const sent = (scope: Page | Locator, name: string) =>
  scope.locator(`select[name="${name}"]`);

// For a helper used with and without scripts: the skin when it is there, else the browser's select.
export async function chooseEither(
  scope: Page | Locator,
  field: string,
  name: string,
  option: string,
) {
  if (await scope.locator('[role="combobox"]:not(select)').count())
    await choose(scope, field, option);
  else await sent(scope, name).selectOption({ label: option });
}

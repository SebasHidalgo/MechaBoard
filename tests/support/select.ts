import { expect, type Locator, type Page } from "@playwright/test";

// Its skin, once the scripts run: before them the browser's own select is the combobox.
export const skin = (scope: Page | Locator, field: string | RegExp) =>
  scope
    .getByRole("combobox", { name: field, exact: typeof field === "string" })
    .and(scope.locator(":not(select)"));

const pageOf = (scope: Page | Locator) =>
  "goto" in scope ? scope : scope.page();

// Into the window as a person scrolls it: the page only, never a box that clips (Playwright's own scrolling would move one).
const inView = (el: Locator) =>
  el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    if (r.top < 96 || r.bottom > innerHeight - 160)
      scrollBy(0, r.top - innerHeight / 3);
  });

// An option deep in a long list: the list's own scroll, as a finger or a wheel moves it.
const inList = (option: Locator) =>
  option.evaluate(
    (o) => {
      const list = o.closest<HTMLElement>("[role=listbox]");
      if (!list) return;
      const top =
        o.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (top < 0 || top + o.clientHeight > list.clientHeight)
        list.scrollTop += top - list.clientHeight / 2;
    },
    undefined,
    { timeout: 10_000 },
  );

/** Shown where a pointer lands: its centre in the window, and nothing over it there (a box that clips it, a bar, a toast). */
export async function expectReachable(el: Locator) {
  await expect
    .poll(() =>
      el.evaluate((node) => {
        const r = node.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        if (!r.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight)
          return "outside the window";
        const hit = document.elementFromPoint(x, y);
        return hit && node.contains(hit)
          ? "reachable"
          : `under ${hit?.outerHTML.slice(0, 90)}`;
      }),
    )
    .toBe("reachable");
}

// A tap where the device has touch, else a click; at the element's centre as it is shown.
async function press(page: Page, el: Locator) {
  await expectReachable(el);
  const box = (await el.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (await page.evaluate(() => "ontouchstart" in window))
    await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

export type How = "pointer" | "keyboard";

/** The one select (docs/forms.md, "One select"), as a person uses it: tapped or clicked where it shows, or by its keys. */
export async function choose(
  scope: Page | Locator,
  field: string | RegExp,
  option: string | RegExp,
  how: How = "pointer",
) {
  const exact = typeof field === "string";
  const page = pageOf(scope);
  const box = skin(scope, field);
  await inView(box);
  const list = page.getByRole("listbox", { name: field, exact });
  const wanted = list.getByRole("option", {
    name: option,
    exact: typeof option === "string",
  });
  if (how === "pointer") {
    await press(page, box);
    await expect(list).toBeVisible();
    await inList(wanted);
    await press(page, wanted);
    return;
  }
  await box.focus();
  const searching = await box.evaluate((el) => el.tagName === "INPUT");
  await page.keyboard.press(searching ? "ArrowDown" : "Enter");
  await expect(list).toBeVisible();
  await expectReachable(list);
  if (!searching) await page.keyboard.press("Home");
  const target = await wanted.getAttribute("id");
  const options = await list.getByRole("option").count();
  for (let i = 0; i <= options; i++) {
    if ((await box.getAttribute("aria-activedescendant")) === target) break;
    await page.keyboard.press("ArrowDown");
  }
  await expect(box).toHaveAttribute("aria-activedescendant", target!);
  await expectReachable(wanted);
  await page.keyboard.press("Enter");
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

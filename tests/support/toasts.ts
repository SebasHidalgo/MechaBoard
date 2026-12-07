import { expect, type Page } from "@playwright/test";

// A toast in the "Avisos" region (src/components/ui/toast.tsx); `variant` tells warning from error.
export const toast = (
  page: Page,
  kind: "status" | "alert",
  text: string | RegExp,
  variant?: "success" | "info" | "warning" | "error",
) => {
  const found = page
    .getByRole("region", { name: "Avisos" })
    .getByRole(kind)
    .filter({ hasText: text });
  return variant
    ? found.and(page.locator(`[data-variant="${variant}"]`))
    : found;
};

// Every toast card that enters the page, so one that comes back and closes again still counts.
export async function countToasts(page: Page) {
  await page.addInitScript(() => {
    const seen: Element[] = [];
    Object.assign(window, { seenToasts: seen });
    new MutationObserver((changes) => {
      for (const c of changes)
        for (const n of c.addedNodes)
          if (n instanceof Element && n.closest("[data-toaster]"))
            for (const card of [n, ...n.querySelectorAll("*")])
              if (card.matches("[data-variant]")) seen.push(card);
    }).observe(document, { childList: true, subtree: true });
  });
}
type Seen = { seenToasts: Element[] };
// Read when asked: a card's text lands a frame after the card, and a gone card keeps it.
const seen = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Seen).seenToasts.map((c) => c.textContent ?? ""),
  );
const forget = (page: Page) =>
  page.evaluate(() => void ((window as unknown as Seen).seenToasts.length = 0));

// Past the effects of a page just shown: the scripts running (the region comes with them), two frames and a moment.
const settled = async (page: Page) => {
  await page.locator("[data-toaster]").waitFor({ state: "attached" });
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setTimeout(done, 300)),
        ),
      ),
  );
};

const none = async (page: Page, said: RegExp, how: string) => {
  await settled(page);
  expect(
    (await seen(page)).filter((t) => said.test(t)),
    how,
  ).toEqual([]);
};

// An answer the address carried (?codigo=vencido): it shows, the address forgets it, and neither a reload nor Back brings it back.
export async function onceFromAddress(
  page: Page,
  url: string,
  said: RegExp,
  { param, kind = "status" }: { param: string; kind?: "status" | "alert" },
) {
  await page.goto(url);
  const answer = toast(page, kind, said);
  await expect(answer).toBeVisible();
  await expect
    .poll(() => new URL(page.url()).searchParams.has(param), {
      message: `the address forgets ?${param}=`,
    })
    .toBe(false);
  await answer.getByRole("button", { name: "Cerrar aviso" }).click();
  await forget(page);
  await page.reload();
  await none(page, said, "a reload");
  await page.goto("about:blank");
  await page.goBack();
  await none(page, said, "Back from another page");
}

type Trip = {
  away: () => Promise<void>;
  back: () => Promise<void>;
  here: RegExp;
  kind?: "status" | "alert";
};

// A request's toast, closed by hand, then gone and back by link, Back, Forward and a reload.
export async function neverAgain(
  page: Page,
  said: RegExp,
  { away, back, here, kind = "status" }: Trip,
) {
  const answer = toast(page, kind, said);
  await expect(answer).toBeVisible();
  await answer.getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(answer).toHaveCount(0);
  await forget(page);
  const leave = async () => {
    await away();
    await expect(page).not.toHaveURL(here);
  };

  await leave();
  await back();
  await expect(page).toHaveURL(here);
  await none(page, said, "back by link");

  await leave();
  await page.goBack();
  await expect(page).toHaveURL(here);
  await none(page, said, "back with Back");

  await page.goForward();
  await expect(page).not.toHaveURL(here);
  await page.goBack();
  await expect(page).toHaveURL(here);
  await none(page, said, "Forward, then Back");

  await page.reload();
  await expect(page).toHaveURL(here);
  await none(page, said, "a reload");
}

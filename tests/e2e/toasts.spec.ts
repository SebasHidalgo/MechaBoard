import { expect, test } from "@playwright/test";
import { openGuide } from "../support/guide";
import { toast } from "../support/toasts";

// The messages rule (docs/design-system.md, "Messages"), on the guide's samples.
test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await openGuide(page, "avisos");
});

test("a success closes on its own after 5 s; an error stays until it is closed", async ({
  page,
}) => {
  const trigger = page.getByRole("button", { name: "Aviso de éxito" });
  await trigger.click();
  const success = toast(page, "status", "Orden guardada");
  await expect(success).toBeVisible();
  // A toast never takes focus.
  await expect(trigger).toBeFocused();
  await page.clock.runFor(4_000);
  await expect(success).toBeVisible();
  await page.clock.runFor(1_500);
  await expect(success).toHaveCount(0);

  await page.getByRole("button", { name: "Aviso de error" }).click();
  const error = toast(page, "alert", "No se pudo enviar");
  await expect(error).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(error).toBeVisible();
  const close = error.getByRole("button", { name: "Cerrar aviso" });
  // The toast drops in; its size counts once it has landed.
  await error.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  const box = (await close.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await close.click();
  await expect(error).toHaveCount(0);
});

test("each variant has its role, and the same message twice is one toast", async ({
  page,
}) => {
  for (const name of ["Aviso de información", "Aviso de atención"])
    await page.getByRole("button", { name }).click();
  await expect(toast(page, "status", "Se le avisó")).toBeVisible();
  await expect(toast(page, "alert", "va atrasada")).toBeVisible();
  await page.getByRole("button", { name: "Aviso de atención" }).click();
  await expect(toast(page, "alert", "va atrasada")).toHaveCount(1);
});

test("hovering a success holds it open", async ({ page, isMobile }) => {
  test.skip(isMobile, "no pointer to hover with");
  await page.getByRole("button", { name: "Aviso de éxito" }).click();
  const success = toast(page, "status", "Orden guardada");
  await success.hover();
  await page.clock.runFor(20_000);
  await expect(success).toBeVisible();
  await page.mouse.move(0, 0);
  await page.clock.runFor(5_500);
  await expect(success).toHaveCount(0);
});

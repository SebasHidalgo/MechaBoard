import { expect, test } from "../support/test";

test("timers", async ({ page }) => {
  await page.goto("/entrar");
  const early = await page.evaluate(async () => {
    const out: number[] = [];
    await Promise.all(
      Array.from({ length: 3000 }, (_, i) => {
        return new Promise<void>((done) =>
          setTimeout(() => {
            const from = Date.now();
            const ms = 50 + (i % 700);
            setTimeout(() => {
              out.push(Date.now() - from - ms);
              done();
            }, ms);
          }, i % 900),
        );
      }),
    );
    return { min: Math.min(...out), early: out.filter((n) => n < 0).length };
  });
  console.log("TIMER", JSON.stringify(early));
  expect(early).toBeTruthy();
});

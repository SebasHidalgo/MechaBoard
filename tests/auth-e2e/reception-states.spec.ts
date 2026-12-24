import type { Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged } from "../support/damages";
import { linked } from "../support/link-code";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";

// What each state of a reception offers on its page, and what each action's address says once it may not (docs/f2.md, "What each state allows", F2-K2). The server's and the database's refusals: tests/db/reception-states.test.ts.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);

const photoButton = (page: Page) =>
  page.locator("main button").filter({ hasText: /^Agregar una foto$/ });
const offered = async (page: Page) => {
  const main = page.locator("main");
  const has = async (name: RegExp) =>
    (await main
      .getByRole("link", { name })
      .or(main.getByRole("button", { name }))
      .count()) > 0;
  return {
    correct: await has(/^Corregir/),
    // In the page from the server, and shown once its scripts arrive: read either way.
    photo: (await photoButton(page).count()) > 0,
    estimate: await has(/^(Poner|Cambiar) fecha estimada$/),
    void: await has(/^Anular recepción$/),
    link: await has(/^(Crear|Reenviar) enlace$/),
  };
};
const ALL = {
  correct: true,
  photo: true,
  estimate: true,
  void: true,
  link: true,
};
const NONE = {
  correct: false,
  photo: false,
  estimate: false,
  void: false,
  link: false,
};

test("received and pending offer every action; voided or with its customer erased, none, and each address says why (F2-K2)", async ({
  page,
}) => {
  const t = await arrange.team("estados");
  const received = async () => {
    const d = await arrange.draft(t);
    await db.query("UPDATE receptions SET damages = '[]' WHERE id = $1", [
      d.id,
    ]);
    await receiveAsOwner(db, "id = $1", [d.id]);
    // The link needs the customer's email (F2-J4).
    await db.query(
      "UPDATE customers SET email = 'dora.estados@example.com' WHERE id = (SELECT customer_id FROM vehicles WHERE id = $1)",
      [d.vehicle],
    );
    return d.id;
  };
  const erase = (reception: string) =>
    arrange.written(
      t.owner,
      "UPDATE customers SET erased_at = now() WHERE id = (SELECT customer_id FROM receptions WHERE id = $1) RETURNING id",
      [reception],
    );
  const open = await received();
  const pending = (await linked(arrange, t)).id;
  const voided = await received();
  const erased = await received();
  const waiting = (await linked(arrange, t)).id;
  // Only a member voids: written here as the screen leaves it.
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "ALTER TABLE receptions DISABLE TRIGGER receptions_guard",
    );
    await client.query(
      "UPDATE receptions SET status = 'voided', void_reason = 'Por error.', voided_at = now(), voided_by = $2 WHERE id = $1",
      [voided, t.owner.id],
    );
    await client.query(
      "ALTER TABLE receptions ENABLE TRIGGER receptions_guard",
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  await erase(erased);
  await erase(waiting);

  await signIn(page, t.owner.email);
  for (const [id, expected] of [
    [open, ALL],
    [pending, ALL],
    [voided, NONE],
    [erased, NONE],
    [waiting, NONE],
  ] as const) {
    await page.goto(`/app/recepciones/${id}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await offered(page), id).toEqual(expected);
    if (expected.photo) await expect(photoButton(page)).toBeVisible();
  }

  const GONE = "Los datos de su cliente se borraron";
  const VOIDED = "Esta recepción está anulada";
  for (const [id, path, title] of [
    [voided, "fecha", VOIDED],
    [voided, "corregir?paso=3", VOIDED],
    [voided, "anular", "Esta recepción ya está anulada"],
    [erased, "fecha", GONE],
    [erased, "corregir?paso=3", GONE],
    [erased, "anular", GONE],
    [waiting, "fecha", GONE],
    [waiting, "corregir?paso=3", GONE],
    [waiting, "anular", GONE],
  ] as const) {
    await page.goto(`/app/recepciones/${id}/${path}`);
    await expect(page.getByText(title), `${path} of ${id}`).toBeVisible();
    // No form to send: only the way back.
    await expect(page.locator("main form"), path).toHaveCount(0);
    await expect(
      page
        .locator("main")
        .getByRole("link", { name: /recepción/i })
        .first(),
    ).toBeVisible();
  }
});

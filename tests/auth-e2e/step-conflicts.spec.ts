import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, stepUrl } from "../support/damages";
import { drafted, running } from "../support/edit-forms";
import { withoutLive } from "../support/live";
import { pastGuard } from "../support/past-guard";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Someone else's save of the same reception's step (F2-F2, F2-K2; docs/forms.md): never lent to what was typed before it, and the focus back where it was. With Realtime out, so the server's refusal is what answers.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const { team, written, draft } = arranged(db);
let t: Awaited<ReturnType<typeof team>>;
let signed: Awaited<ReturnType<BrowserContext["storageState"]>>;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(60_000);
  t = await team("paso");
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, t.reception.email);
  signed = await context.storageState();
  await context.close();
});
test.afterAll(() => db.end());

const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, scripts = true) {
  const context = await browser.newContext({
    storageState: signed,
    javaScriptEnabled: scripts,
  });
  opened.push(context);
  const page = await context.newPage();
  if (scripts) await withoutLive(page);
  return page;
}
const LO_SUYO = "Se guardó lo suyo sobre lo de la otra persona.";
const said = () => `${t.owner.name} guardó este paso mientras usted escribía`;
const notice = (page: Page) =>
  page.getByRole("status").filter({ hasText: said() });
const dialog = (page: Page) => page.getByRole("dialog", { name: said() });
const next = (page: Page) =>
  page.getByRole("button", { name: "Seguir", exact: true });
const words = (page: Page) =>
  page.getByRole("textbox", { name: "Lo que dice el cliente" });
const theirs = (id: string, set: string) =>
  written(t.owner, `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`, [
    id,
  ]);
const saved = (id: string) =>
  db
    .query("SELECT * FROM receptions WHERE id = $1", [id])
    .then((r) => r.rows[0]);

// Each step typed in this person's way and saved by the other in theirs; step 3's is below.
const STEPS: {
  step: 2 | 4 | 5 | 6 | 7;
  // The draft as both open it, when the step needs more than steps 2 to 4 answered.
  first?: string;
  type: (page: Page) => Promise<unknown>;
  // What says that its draft is stored.
  typed: string;
  theirs: string;
  row: [label: string, theirs: string, mine: string];
  mine: Record<string, unknown>;
}[] = [
  {
    step: 2,
    type: async (page) => {
      await page.getByText("Lo trae otra persona").click();
      await page
        .getByRole("textbox", { name: "Nombre de quien lo trae" })
        .fill("Eva Ñ Mía");
    },
    typed: "Eva Ñ Mía",
    theirs: "brought_by_name = 'Beto Ñ Suyo'",
    row: ["Quién lo trae", "Beto Ñ Suyo", "Eva Ñ Mía"],
    mine: { brought_by_name: "Eva Ñ Mía" },
  },
  {
    step: 4,
    first: "odometer_unreadable = false, odometer_km = 90000",
    type: (page) =>
      page
        .getByRole("textbox", { name: "Kilometraje", exact: true })
        .fill("91234"),
    typed: "91",
    theirs: "odometer_km = 95678",
    row: ["Kilometraje", "95", "91"],
    mine: { odometer_km: 91234 },
  },
  {
    step: 5,
    type: (page) =>
      page.locator("label").filter({ hasText: "Sin daños visibles" }).click(),
    typed: ",true]",
    theirs: `damages = '[{"zone":"hood","kinds":["dent"]}]'`,
    row: ["Daños", "Capó", "Sin daños visibles"],
    mine: { damages: [] },
  },
  {
    step: 6,
    first: `damages = '[]', belongings = '[{"item":"jack"}]', step = 6`,
    type: (page) => page.getByRole("textbox", { name: /^Nota/ }).fill("La mía"),
    typed: "La mía",
    theirs: "belongings_note = 'La de ella'",
    row: ["Nota de las pertenencias", "La de ella", "La mía"],
    mine: { belongings_note: "La mía" },
  },
  {
    step: 7,
    first: "damages = '[]', belongings = '[]', step = 6",
    type: async (page) => {
      await page
        .locator("label")
        .filter({ hasText: "No se pudieron tomar fotos" })
        .click();
      await page
        .getByRole("textbox", { name: /^Por qué no se pudieron tomar/ })
        .fill("Se dañó la cámara");
    },
    typed: "Se dañó la cámara",
    theirs: "photos_none_reason = 'Sin luz en el taller'",
    row: ["Por qué", "Sin luz en el taller", "Se dañó la cámara"],
    mine: { photos_none_reason: "Se dañó la cámara" },
  },
];
for (const s of STEPS)
  test(`step ${s.step}, reloaded with a draft typed over an older save: said, compared, and «Guardar lo mío» saves it`, async ({
    browser,
  }) => {
    const d = await draft(t);
    if (s.first) await theirs(d.id, s.first);
    const page = await as(browser);
    await page.goto(stepUrl(d.id, s.step));
    await running(page);
    await s.type(page);
    await drafted(page, s.typed);
    await theirs(d.id, s.theirs);
    await page.reload();
    await running(page);
    await expect(notice(page)).toBeVisible();
    await page.getByRole("button", { name: "Ver cambios" }).click();
    const row = page.locator("dl > div").filter({
      has: page.locator("dt", { hasText: new RegExp(`^${s.row[0]}$`) }),
    });
    await expect(row).toContainText(s.row[1]);
    await expect(row).toContainText(s.row[2]);
    await dialog(page).getByRole("button", { name: "Guardar lo mío" }).click();
    await expect.poll(() => saved(d.id)).toMatchObject(s.mine);
  });

test("a reception's step, reloaded with a draft typed over an older save: said, refused, and compared", async ({
  browser,
}) => {
  const d = await draft(t);
  const page = await as(browser);
  await page.goto(stepUrl(d.id, 3));
  await running(page);
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words.fill("Lo mío");
  await drafted(page, "Lo mío");
  await theirs(d.id, "reported = 'Lo de ella'");
  await page.reload();
  await running(page);
  await expect(words).toHaveValue("Lo mío");
  const title = `${t.owner.name} guardó este paso mientras usted escribía`;
  await expect(
    page.getByRole("status").filter({ hasText: title }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page.getByRole("dialog", { name: title })).toContainText(
    "Lo de ella",
  );
  const { rows } = await db.query(
    "SELECT reported FROM receptions WHERE id = $1",
    [d.id],
  );
  expect(rows[0].reported).toBe("Lo de ella");
});

test("a reception's step, without scripts: refused for its own field on a page someone saved since, the next save is compared, never over theirs", async ({
  browser,
}) => {
  const d = await draft(t);
  const page = await as(browser, false);
  await page.goto(stepUrl(d.id, 3));
  await written(
    t.owner,
    "UPDATE receptions SET reported = 'Lo de ella' WHERE id = $1 RETURNING id",
    [d.id],
  );
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words.fill(" ");
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page.getByText("Anote qué reporta el cliente")).not.toHaveCount(
    0,
  );
  await expect(
    page.getByRole("status").filter({
      hasText: `${t.owner.name} guardó este paso mientras usted escribía`,
    }),
  ).toBeVisible();
  // Its button needs the scripts.
  await expect(page.getByRole("button", { name: "Ver cambios" })).toHaveCount(
    0,
  );
  await words.fill("Lo mío");
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page).toHaveURL(/conflicto=1/);
  await expect(page.getByRole("main")).toContainText("Lo de ella");
  await expect(page.getByRole("main")).toContainText("Lo mío");
});

test("a notice that came with the page stays where it was drawn as the scripts arrive, and moves no field", async ({
  browser,
}) => {
  const d = await draft(t);
  const page = await as(browser);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/_next/static/chunks/**/*.js", async (r) => {
    await held;
    await r.continue().catch(() => {});
  });
  await page.goto(stepUrl(d.id, 3), { waitUntil: "commit" });
  await expect(words(page)).toBeVisible();
  await theirs(d.id, "reported = 'Lo de ella'");
  await words(page).fill(" ");
  await next(page).click();
  await expect(notice(page)).toBeVisible();
  const at = async () => [
    (await notice(page).boundingBox())!.y,
    (await words(page).boundingBox())!.y,
  ];
  const before = await at();
  release();
  await running(page);
  await expect(page.getByRole("button", { name: "Ver cambios" })).toBeVisible();
  expect(await at()).toEqual(before);
  expect(before[0]).toBeLessThan(before[1]);
});

// A send whose answer never reaches the page: the server saved it, and the page is loaded again.
test("step 3 reloaded before its own save's answer: nothing to choose, nothing said, and «Seguir» goes on", async ({
  browser,
}) => {
  const d = await draft(t);
  const page = await as(browser);
  await page.goto(stepUrl(d.id, 3));
  await running(page);
  await words(page).fill("Lo mismo");
  await drafted(page, "Lo mismo");
  const { revision } = await saved(d.id);
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = (...sent) => {
      const answer = real(...sent);
      return sent[1]?.method === "POST" ? new Promise(() => {}) : answer;
    };
  });
  await next(page).click();
  await expect
    .poll(async () => (await saved(d.id)).revision)
    .toBeGreaterThan(revision);
  await page.reload();
  await running(page);
  await expect(words(page)).toHaveValue("Lo mismo");
  await expect(page.getByRole("button", { name: "Ver cambios" })).toHaveCount(
    0,
  );
  await next(page).click();
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=4$`));
});

test("step 3 reloaded with the very words someone else saved: nothing said, and «Seguir» goes on", async ({
  browser,
}) => {
  const d = await draft(t);
  const page = await as(browser);
  await page.goto(stepUrl(d.id, 3));
  await running(page);
  await words(page).fill("Lo mismo");
  await drafted(page, "Lo mismo");
  await theirs(d.id, "reported = 'Lo mismo'");
  await page.reload();
  await running(page);
  await expect(words(page)).toHaveValue("Lo mismo");
  await expect(notice(page)).toHaveCount(0);
  await next(page).click();
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=4$`));
});

// Typed over a page someone saved since, step 3 or 4; the refusal opens the dialog.
async function stale(page: Page, step: 3 | 4, scripts = true) {
  const d = await draft(t);
  if (step === 4)
    await theirs(d.id, "odometer_unreadable = false, odometer_km = 90000");
  await page.goto(stepUrl(d.id, step));
  if (scripts) await running(page);
  await theirs(
    d.id,
    step === 4 ? "odometer_km = 95678" : "reported = 'Lo de ella'",
  );
  const field =
    step === 4
      ? page.getByRole("textbox", { name: "Kilometraje", exact: true })
      : words(page);
  await field.fill(step === 4 ? "91234" : "Lo mío");
  return { id: d.id, field };
}
const later = (page: Page) =>
  dialog(page).getByRole("button", { name: "Decidir después" }).click();

test("a step's conflict closed, the focus is on «Seguir», sent by a tap, by Enter or by «Guardar y salir»", async ({
  browser,
}) => {
  const page = await as(browser);
  await stale(page, 3);
  await next(page).click();
  await later(page);
  await expect(next(page)).toBeFocused();

  const { field } = await stale(page, 4);
  await field.press("Enter");
  await later(page);
  await expect(next(page)).toBeFocused();

  await stale(page, 3);
  await page.getByRole("link", { name: "Salir", exact: true }).click();
  await page.getByRole("button", { name: "Guardar y salir" }).click();
  await later(page);
  await expect(next(page)).toBeFocused();
});

for (const choice of ["Guardar lo mío", /^Usar lo de /])
  test(`«Ver cambios», then ${choice instanceof RegExp ? "«Usar lo de…»" : `«${choice}»`} in a step: the focus is on «Seguir», never lost with the notice`, async ({
    browser,
  }) => {
    const page = await as(browser);
    const { id } = await stale(page, 3);
    await next(page).click();
    await later(page);
    await page.getByRole("button", { name: "Ver cambios" }).click();
    await dialog(page).getByRole("button", { name: choice }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(notice(page)).toHaveCount(0);
    await expect(next(page)).toBeFocused();
    await expect(words(page)).toHaveValue(
      choice instanceof RegExp ? "Lo de ella" : "Lo mío",
    );
    expect((await saved(id)).reported).toBe(
      choice instanceof RegExp ? "Lo de ella" : "Lo mío",
    );
  });

test("a step's conflict closed and the very words of theirs typed: «Ver cambios» has nothing to choose, and it goes (F2-L)", async ({
  browser,
}) => {
  const page = await as(browser);
  await stale(page, 3);
  await next(page).click();
  await later(page);
  await words(page).fill("Lo de ella");
  await page.getByRole("button", { name: "Ver cambios" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await expect(next(page)).toBeFocused();
});

// The comparison is open while they save another step: nothing of what it shows changed.
for (const scripts of [true, false])
  test(`«Guardar lo mío» saves at the first tap though another step was saved with the comparison open, ${scripts ? "with" : "without"} scripts (DANOS4)`, async ({
    browser,
  }) => {
    const page = await as(browser, scripts);
    const { id } = await stale(page, 3, scripts);
    await next(page).click();
    if (scripts) await expect(dialog(page)).toBeVisible();
    else await expect(page).toHaveURL(/conflicto=1/);
    await theirs(id, "odometer_km = 95678, odometer_unreadable = false");
    await page.getByRole("button", { name: "Guardar lo mío" }).click();
    await expect
      .poll(() => saved(id))
      .toMatchObject({ reported: "Lo mío", odometer_km: 95678 });
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(
      new RegExp(
        `recepcion=${id}&paso=3${scripts ? "" : "&aviso=recepcion-lo-suyo"}$`,
      ),
    );
    await expect(
      toast(page, "status", scripts ? "Se guardó lo suyo." : LO_SUYO),
    ).toBeVisible();
  });

// A step left without its answer, as a move leaves it: a later step asks for it first.
const unanswered = (id: string) =>
  pastGuard(db, "receptions", ["receptions_guard"], (c) =>
    c.query("UPDATE receptions SET reported = NULL WHERE id = $1", [id]),
  );
const REPORT_FIRST = "Primero anote lo que reporta el cliente, en el paso 3.";
// The list of steps; on a phone its header opens it.
async function go(page: Page, title: string) {
  const list = page.getByRole("list", { name: "Pasos" });
  const chosen = list.getByRole("button", { name: new RegExp(`^${title}`) });
  if (!(await chosen.isVisible()))
    await page.locator("summary", { hasText: /^Paso \d de 8/ }).click();
  await chosen.click();
}

test("a refused «Seguir»'s message goes as the next one goes on: another step saved meanwhile, then nothing to choose (DANOS4)", async ({
  browser,
}) => {
  const d = await draft(t);
  const page = await as(browser);
  await page.goto(stepUrl(d.id, 3));
  await running(page);
  await words(page).fill("Lo mío");
  await theirs(d.id, "odometer_km = 95678, odometer_unreadable = false");
  await next(page).click();
  const message = toast(page, "alert", /^Alguien más guardó esta recepción/);
  await expect(message).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=3$`));
  await next(page).click();
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=4$`));
  await expect(message).toHaveCount(0);
});

test("a refused «Seguir»'s message goes with its step: by the list, by «Atrás», out of the reception (DANOS4)", async ({
  browser,
}) => {
  const d = await draft(t);
  await unanswered(d.id);
  const page = await as(browser);
  const message = toast(page, "alert", REPORT_FIRST);
  for (const [leave, to] of [
    [() => go(page, "Qué reporta el cliente"), /&paso=3$/],
    [
      () => page.getByRole("button", { name: "Atrás", exact: true }).click(),
      /&paso=3$/,
    ],
    [
      () => page.getByRole("link", { name: "Salir", exact: true }).click(),
      /\/app$/,
    ],
  ] as const) {
    await page.goto(stepUrl(d.id, 4));
    await running(page);
    await next(page).click();
    await expect(message).toBeVisible();
    await leave();
    await expect(page).toHaveURL(to);
    await expect(message).toHaveCount(0);
  }
});

// The page knows nothing of it: Realtime is out, and only the server's answer says it.
test("a step left without its answer since the page was drawn: «Seguir» says it, and so does «Guardar lo mío» with the comparison open (DANOS4)", async ({
  browser,
}) => {
  const page = await as(browser);
  const message = toast(page, "alert", REPORT_FIRST);
  const d = await draft(t);
  await page.goto(stepUrl(d.id, 4));
  await running(page);
  await unanswered(d.id);
  await next(page).click();
  await expect(message).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=4$`));

  const { id } = await stale(page, 4);
  await next(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(message).toHaveCount(0);
  await unanswered(id);
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(message).toBeVisible();
  expect((await saved(id)).odometer_km).toBe(95678);
});

test("this same step saved again with the comparison open: «Guardar lo mío» is refused and shows the newer version, and then saves over it (DANOS4)", async ({
  browser,
}) => {
  const page = await as(browser);
  const { id } = await stale(page, 3);
  await next(page).click();
  await expect(dialog(page)).toContainText("Lo de ella");
  await theirs(id, "reported = 'Lo último de ella'");
  const mine = page.getByRole("button", { name: "Guardar lo mío" });
  await mine.click();
  await expect(dialog(page)).toContainText("Lo último de ella");
  expect((await saved(id)).reported).toBe("Lo último de ella");
  await mine.click();
  await expect(toast(page, "status", "Se guardó lo suyo.")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect((await saved(id)).reported).toBe("Lo mío");
});

for (const scripts of [true, false])
  test(`the very words someone else saved since, ${scripts ? "with" : "without"} scripts: «Seguir» goes on, with nothing to choose (F2-L)`, async ({
    browser,
  }) => {
    const page = await as(browser, scripts);
    const { id, field } = await stale(page, 3, scripts);
    await field.fill("Lo de ella");
    await next(page).click();
    await expect(page).toHaveURL(new RegExp(`recepcion=${id}&paso=4$`));
    expect((await saved(id)).reported).toBe("Lo de ella");
  });

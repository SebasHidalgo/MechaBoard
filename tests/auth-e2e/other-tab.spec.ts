import type { Cookie, Page } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { addAccount } from "../../tools/local/accounts.mjs";
import { registerShop, signUp } from "../support/auth";
import { withoutLive } from "../support/live";
import { choose } from "../support/select";
import { toast } from "../support/toasts";
import { expect, test } from "../support/test";

// What a page left open sees when another tab, or another person, changed things meanwhile.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const MEANWHILE = "mientras usted tenía esto abierto";

// Pressed until its dialog shows: a press before the page's scripts does nothing yet.
async function opens(page: Page, press: () => Promise<unknown>) {
  const sheet = page.getByRole("dialog");
  await expect(async () => {
    await press();
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  return sheet;
}

test.describe("a dialog on a row that changed meanwhile closes and says what happened", () => {
  // One owner and shop per engine; each case writes its own row straight in the database.
  let session: Cookie[] = [];
  let shopId = "";
  let ownerId = "";
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext();
    const page = await context.newPage();
    const email = `dueno-filas+${Date.now()}@mechaboard.test`;
    await registerShop(page, email, "Dueño Filas", "Taller Ñ Filas");
    session = await context.cookies();
    const { rows } = await db.query(
      `SELECT m.shop_id, m.profile_id FROM memberships m JOIN auth.users u ON u.id = m.profile_id
       WHERE u.email = $1`,
      [email],
    );
    ({ shop_id: shopId, profile_id: ownerId } = rows[0]);
    await context.close();
  });

  // With Realtime the page would follow the change itself (docs/realtime.md); without it, the server's refusal answers.
  async function signedIn(page: Page, path: string) {
    await withoutLive(page);
    await page.context().addCookies(session);
    await page.goto(path);
  }

  // A person in the shop who never signs in here; she chose the feminine form.
  async function member(name: string, role = "mechanic") {
    const id = randomUUID();
    const c = await db.connect();
    await addAccount(c, `miembro-${id}@mechaboard.test`, undefined, id).finally(
      () => c.release(),
    );
    await db.query(
      "INSERT INTO profiles (id, name, role_form) VALUES ($1, $2, 'feminine')",
      [id, name],
    );
    const { rows } = await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3) RETURNING id",
      [shopId, id, role],
    );
    return { profileId: id, membershipId: rows[0].id as string };
  }

  async function invitation(email: string, lasts = "7 days") {
    const { rows } = await db.query(
      `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by, expires_at)
       VALUES ($1, 'mechanic', $2, $3, $4, now() + $5::interval) RETURNING id, expires_at`,
      [
        shopId,
        email,
        createHash("sha256").update(randomUUID()).digest("hex"),
        ownerId,
        lasts,
      ],
    );
    return rows[0] as { id: string; expires_at: Date };
  }

  const pendingRow = (page: Page, email: string) =>
    page
      .getByRole("region", { name: "Invitaciones pendientes" })
      .getByRole("listitem")
      .filter({ hasText: email });

  test("«Revocar» in two tabs: the second says it was already revoked", async ({
    page,
  }) => {
    const email = `dos-pestanas+${Date.now()}@mechaboard.test`;
    await invitation(email);
    const revocations = async () =>
      (
        await db.query(
          "SELECT count(*)::int AS n FROM membership_events WHERE shop_id = $1 AND action = 'invitation.revoked'",
          [shopId],
        )
      ).rows[0].n as number;
    await signedIn(page, "/app/ajustes/equipo");
    const sheet = await opens(page, () =>
      pendingRow(page, email).getByRole("button", { name: "Revocar" }).click(),
    );
    // Guillermo's steps: another tab revokes the same invitation first.
    const other = await page.context().newPage();
    await other.goto("/app/ajustes/equipo");
    const otherSheet = await opens(other, () =>
      pendingRow(other, email).getByRole("button", { name: "Revocar" }).click(),
    );
    await otherSheet.getByRole("button", { name: "Sí, revocar" }).click();
    await expect(toast(other, "status", "Invitación revocada.")).toBeVisible();
    await other.close();
    const revoked = await revocations();

    await sheet.getByRole("button", { name: "Sí, revocar" }).click();
    await expect(
      toast(
        page,
        "status",
        `Esa invitación ya estaba revocada: la revocaron ${MEANWHILE}.`,
        "info",
      ),
    ).toBeVisible();
    await expect(toast(page, "status", "Invitación revocada.")).toHaveCount(0);
    await expect(sheet).toBeHidden();
    await expect(pendingRow(page, email)).toHaveCount(0);
    // Its button is gone: focus goes to its section's heading, never to the page's start.
    await expect(
      page.getByRole("heading", { name: "Invitaciones pendientes" }),
    ).toBeFocused();
    expect(await revocations()).toBe(revoked);
  });

  // What happened to the invitation in the other tab, and what the dialog then says.
  const changes = {
    revoked: {
      says: `Esa invitación ya estaba revocada: la revocaron ${MEANWHILE}.`,
      lasts: "7 days",
      happen: (id: string) =>
        db.query(
          "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
          [id, ownerId],
        ),
    },
    accepted: {
      says: "Esa invitación ya fue aceptada: la persona ya entró al taller.",
      lasts: "7 days",
      happen: async (id: string) => {
        const joiner = await member(`Ñ Aceptó ${Date.now()}`);
        await db.query(
          "UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
          [id, joiner.profileId],
        );
      },
    },
    // Written to run out a few seconds after the page shows it: by the confirmation it has.
    expired: {
      says: `Esa invitación venció ${MEANWHILE}.`,
      lasts: "10 seconds",
      happen: async () => {},
    },
  };

  for (const [button, confirm] of [
    ["Revocar", "Sí, revocar"],
    ["Reenviar", "Sí, reenviar"],
  ] as const)
    for (const [now, change] of Object.entries(changes)) {
      if (button === "Revocar" && now === "revoked") continue;
      test(`«${button}» on an invitation ${now} meanwhile`, async ({
        page,
      }) => {
        const email = `fila-${now}+${Date.now()}@mechaboard.test`;
        const inv = await invitation(email, change.lasts);
        await signedIn(page, "/app/ajustes/equipo");
        const sheet = await opens(page, () =>
          pendingRow(page, email).getByRole("button", { name: button }).click(),
        );
        await change.happen(inv.id);
        const before = await db.query(
          "SELECT i.*, (SELECT count(*) FROM invitation_emails e WHERE e.invitation_id = i.id) AS emails FROM invitations i WHERE i.id = $1",
          [inv.id],
        );
        if (now === "expired")
          await expect
            .poll(() => Date.now() > inv.expires_at.getTime() + 500, {
              timeout: 30_000,
            })
            .toBe(true);
        await sheet.getByRole("button", { name: confirm }).click();
        await expect(toast(page, "status", change.says, "info")).toBeVisible();
        await expect(sheet).toBeHidden();
        await expect(pendingRow(page, email)).toHaveCount(0);
        // Nothing was revoked or sent on top of what happened.
        const after = await db.query(
          "SELECT i.*, (SELECT count(*) FROM invitation_emails e WHERE e.invitation_id = i.id) AS emails FROM invitations i WHERE i.id = $1",
          [inv.id],
        );
        expect(after.rows).toEqual(before.rows);
      });
    }

  const dialogs = {
    "role change": {
      open: (page: Page, name: string) =>
        choose(page, `Rol de ${name}`, "Recepción"),
      confirm: "Sí, cambiar",
    },
    removal: {
      open: (page: Page, name: string) =>
        page
          .getByRole("button", { name: `Quitar a ${name} del taller` })
          .click(),
      confirm: "Sí, quitar",
    },
  };

  for (const [what, dialog] of Object.entries(dialogs)) {
    test(`a ${what} for someone who left meanwhile`, async ({ page }) => {
      const name = `Ñ Salió ${Date.now()}`;
      const { membershipId } = await member(name);
      await signedIn(page, "/app/ajustes/equipo");
      const sheet = await opens(page, () => dialog.open(page, name));
      await db.query("DELETE FROM memberships WHERE id = $1", [membershipId]);
      await sheet.getByRole("button", { name: dialog.confirm }).click();
      await expect(
        toast(
          page,
          "status",
          `Esa persona ya no está en el taller: salió o la quitaron ${MEANWHILE}.`,
          "info",
        ),
      ).toBeVisible();
      await expect(sheet).toBeHidden();
      await expect(
        page.getByRole("region", { name: "Personas" }).getByText(name),
      ).toHaveCount(0);
    });

    test(`a ${what} for someone whose role changed meanwhile`, async ({
      page,
    }) => {
      const name = `Ñ Subió ${Date.now()}`;
      const { membershipId } = await member(name);
      await signedIn(page, "/app/ajustes/equipo");
      const sheet = await opens(page, () => dialog.open(page, name));
      await db.query("UPDATE memberships SET role = 'admin' WHERE id = $1", [
        membershipId,
      ]);
      await sheet.getByRole("button", { name: dialog.confirm }).click();
      await expect(
        toast(
          page,
          "status",
          `${name} ahora es Administradora: cambió ${MEANWHILE}.`,
          "info",
        ),
      ).toBeVisible();
      await expect(sheet).toBeHidden();
      // The page shows her as she is now; nothing was applied on top.
      await expect(
        page.getByRole("combobox", { name: `Rol de ${name}` }),
      ).toHaveText("Administradora");
      const { rows } = await db.query(
        "SELECT role FROM memberships WHERE id = $1",
        [membershipId],
      );
      expect(rows).toEqual([{ role: "admin" }]);
    });
  }

  test("a hand-over whose person left meanwhile never hands the shop to someone else", async ({
    page,
  }) => {
    const stamp = Date.now();
    const alba = await member(`Alba Sale ${stamp}`, "admin");
    const bruno = await member(`Bruno Queda ${stamp}`, "admin");
    await signedIn(page, "/app/ajustes");
    await choose(page, "Quién recibe el taller", `Alba Sale ${stamp}`);
    await choose(page, "Usted queda como", /^Administrador/);
    const sheet = await opens(page, () =>
      page.getByRole("button", { name: "Traspasar el taller" }).click(),
    );
    await expect(sheet).toContainText(
      `¿Traspasar el taller a Alba Sale ${stamp}?`,
    );
    await db.query("DELETE FROM memberships WHERE id = $1", [
      alba.membershipId,
    ]);
    await sheet.getByRole("button", { name: "Sí, traspasar" }).click();
    await expect(
      toast(
        page,
        "status",
        `Esa persona ya no está en el taller: salió o la quitaron ${MEANWHILE}.`,
        "info",
      ),
    ).toBeVisible();
    await expect(sheet).toBeHidden();
    const { rows } = await db.query(
      "SELECT profile_id, role FROM memberships WHERE id = ANY($1)",
      [[bruno.membershipId]],
    );
    expect(rows).toEqual([{ profile_id: bruno.profileId, role: "admin" }]);
    const owner = await db.query(
      "SELECT role FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [shopId, ownerId],
    );
    expect(owner.rows).toEqual([{ role: "owner" }]);
  });
});

test("someone who never had a shop, with another person's shop remembered, is not told they left one", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90_000);
  await signUp(page, `nunca+${Date.now()}@mechaboard.test`, "Nunca Tuvo");
  await expect(page).toHaveURL(/\/sin-taller/);
  // The cookie a previous person's session left in this browser (it ended without signing out).
  await page
    .context()
    .addCookies([
      { name: "mechaboard_shop", value: randomUUID(), url: baseURL! },
    ]);
  await page.goto("/app");
  const main = page.getByRole("main");
  await expect(
    page.getByRole("heading", { level: 1, name: "Usted no tiene un taller" }),
  ).toBeVisible();
  await expect(main).not.toContainText(/Ya no|tenía abierto/);
  await expect(main.getByRole("link", { name: "Seguir" })).toHaveAttribute(
    "href",
    "/sin-taller",
  );
});

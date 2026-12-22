import { createHash } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type pg from "pg";

// The customer's link asks for a code first (F2-J4): it arrives in the stack's Mailpit, its six digits in the body only.

type Found = { ID: string; Subject: string };
async function mails(to: string): Promise<Found[]> {
  const r = await fetch(
    `${process.env.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
  );
  const { messages = [] } = (await r.json()) as { messages?: Found[] };
  return messages.filter((m) => m.Subject.startsWith("Su código para ver"));
}

/** The code emails the address holds: counted before asking, or an earlier code is read. */
export const codeMails = async (to: string) => (await mails(to)).length;

/** The newest code once more than `seen` code emails reached the address. */
export async function linkCode(to: string, seen: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const all = await mails(to);
    if (all.length > seen) {
      const r = await fetch(
        `${process.env.MAILPIT_URL}/api/v1/message/${all[0].ID}`,
      );
      const { Text } = (await r.json()) as { Text: string };
      return /Su código: (\d{6})/.exec(Text)![1];
    }
    await new Promise((s) => setTimeout(s, 500));
  }
  throw new Error("No code email arrived in Mailpit");
}

/** The link's minute between codes, over in the database: the next one may be asked at once. */
export async function codeMinuteOver(db: pg.Pool, path: string) {
  const hash = createHash("sha256").update(path.split("/r/")[1]).digest("hex");
  await db.query(
    `UPDATE link_codes SET created_at = created_at - interval '61 seconds', expires_at = expires_at - interval '61 seconds'
     WHERE link_id = (SELECT id FROM reception_links WHERE token_hash = $1)`,
    [hash],
  );
}

export const codeField = (page: Page) =>
  page.getByRole("textbox", { name: "Código de 6 números" });

/** Opens the link and confirms it's them: «Enviarme el código», the code from the email, sent by its sixth digit, or by «Confirmar» without scripts; the receipt shows. */
export async function unlock(
  page: Page,
  path: string,
  email: string,
  { scripts = true } = {},
) {
  await page.goto(path);
  await expect(
    page.getByRole("heading", { level: 1, name: "Confirme que es usted" }),
  ).toBeVisible();
  const seen = await codeMails(email);
  await page.getByRole("button", { name: "Enviarme el código" }).click();
  await expect(codeField(page)).toBeVisible();
  await codeField(page).fill(await linkCode(email, seen));
  if (!scripts) await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Recibimos su vehículo" }),
  ).toBeVisible();
}

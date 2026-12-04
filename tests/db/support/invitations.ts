import { randomUUID } from "node:crypto";
import { shopWithOwner } from "../../support/shops";
import { account, hash, owner } from "./contexts";

const DAY = 86_400_000;

// A team invitation from a fresh shop, as the owner: a link (no address) or by email; cleanUp takes the shop with its host.
export async function teamInvitation(
  email: string | null,
  opts: { expired?: boolean; revoked?: boolean; token?: string } = {},
) {
  const host = await account(`anfitrion-${randomUUID()}@prueba.cr`, {
    name: "Dueña Ñ",
  });
  const shop = await shopWithOwner(host, {
    name: "Taller Equipo Ñ",
    canton: "103",
    phone: "2222-3333",
  });
  const token = opts.token ?? randomUUID();
  const created = new Date(Date.now() - (opts.expired ? 10 : 0) * DAY);
  await owner.query(
    `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by, created_at, expires_at, revoked_at, revoked_by)
     VALUES ($1, 'mechanic', $2, $3, $4, $5, $6, $7, $8)`,
    [
      shop.id,
      email,
      hash(token),
      host,
      created,
      new Date(created.getTime() + 7 * DAY),
      opts.revoked ? new Date() : null,
      opts.revoked ? host : null,
    ],
  );
  return { token, hash: hash(token), shop: shop.id, host };
}

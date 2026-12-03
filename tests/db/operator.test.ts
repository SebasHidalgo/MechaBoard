import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { withOperator } from "@/server/db";
import { withGuest } from "@/server/db/guest";
import { admin, cleanUp, shopInvitation } from "./support/contexts";

// The admin's context and the signed-out one, as the app opens them (src/server/db/operator.ts).
afterAll(cleanUp);

const mail = () => `operadora-${randomUUID()}@prueba.cr`;
const who = (tx: {
  $queryRaw: (s: TemplateStringsArray) => Promise<unknown>;
}) =>
  tx.$queryRaw`SELECT current_user::text AS role, app.profile_id()::text AS person, app.aal() AS aal`;

describe("withOperator", () => {
  it("runs as app_operator with the person and the session's assurance level", async () => {
    const me = await admin();
    expect(await withOperator({ profileId: me, aal: "aal2" }, who)).toEqual([
      { role: "app_operator", person: me, aal: "aal2" },
    ]);
  });

  it("carries a session without the second factor as it is: the database then shows nothing", async () => {
    const me = await admin();
    await shopInvitation(me, mail());
    const seen = await withOperator(
      { profileId: me, aal: "aal1" },
      (tx) => tx.$queryRaw`SELECT id FROM shop_invitations`,
    );
    expect(seen).toEqual([]);
  });

  it("refuses a level Auth never gives, before the database", async () => {
    const me = await admin();
    await expect(
      withOperator({ profileId: me, aal: "AAL2" as "aal2" }, who),
    ).rejects.toThrow();
    await expect(
      withOperator({ profileId: "nadie", aal: "aal2" }, who),
    ).rejects.toThrow();
  });
});

describe("withGuest", () => {
  it("runs as app_guest, with no person to name", async () => {
    expect(
      await withGuest((tx) => tx.$queryRaw`SELECT current_user::text AS role`),
    ).toEqual([{ role: "app_guest" }]);
    await expect(
      withGuest((tx) => tx.$queryRaw`SELECT app.profile_id()`),
    ).rejects.toThrow();
  });

  it("reads a link's offer and nothing else", async () => {
    const inv = await shopInvitation(await admin(), mail());
    const offer = await withGuest(
      (tx) =>
        tx.$queryRaw`SELECT problem, shop_name FROM app.shop_invitation_offer(${inv.hash})`,
    );
    expect(offer).toEqual([{ problem: null, shop_name: "Taller Ñandú" }]);
    await expect(
      withGuest((tx) => tx.$queryRaw`SELECT id FROM shop_invitations`),
    ).rejects.toThrow();
  });
});

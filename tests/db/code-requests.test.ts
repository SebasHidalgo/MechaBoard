import { createHash, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { saveCodeRequest } from "@/server/db";
import {
  CODE_REQUESTS_PER_EMAIL,
  CODE_REQUESTS_PER_IP,
} from "@/server/modules/signin/limit";
import { as, cleanUp, owner } from "./support/contexts";

// Sign-in codes asked for per IP hash and per address hash, held before Auth is asked (docs/tenancy.md, "Sign-in codes").
afterAll(cleanUp);

const h = () => createHash("sha256").update(randomUUID()).digest("hex");
const hour = () => new Date(Date.now() - 3_600_000);
const LIMITS = { ip: CODE_REQUESTS_PER_IP, email: CODE_REQUESTS_PER_EMAIL };
const insert = (ip: string, email: string) =>
  as(
    "app_guest",
    {},
    "INSERT INTO code_requests (ip_hash, email_hash) VALUES ($1, $2)",
    [ip, email],
  );
const count = async (column: "ip_hash" | "email_hash", value: string) =>
  (
    await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM code_requests WHERE ${column} = $1`,
      [value],
    )
  ).rows[0].n;

describe("the database's limit, whatever the server does", () => {
  it(`refuses the ${CODE_REQUESTS_PER_IP + 1}th request in an hour from one IP hash (MB021)`, async () => {
    const ip = h();
    for (let i = 0; i < CODE_REQUESTS_PER_IP; i++)
      expect(await insert(ip, h())).toEqual([]);
    expect(await insert(ip, h())).toBe("MB021");
    expect(await count("ip_hash", ip)).toBe(CODE_REQUESTS_PER_IP);
  });

  it(`refuses the ${CODE_REQUESTS_PER_EMAIL + 1}th request in an hour for one address, from any IP (MB021)`, async () => {
    const email = h();
    for (let i = 0; i < CODE_REQUESTS_PER_EMAIL; i++)
      expect(await insert(h(), email)).toEqual([]);
    expect(await insert(h(), email)).toBe("MB021");
  });

  it("dates each request itself, and counts only the last hour", async () => {
    const ip = h();
    await owner.query(
      "INSERT INTO code_requests (ip_hash, email_hash, created_at) SELECT $1, $2, now() - interval '61 minutes' FROM generate_series(1, $3)",
      [ip, h(), CODE_REQUESTS_PER_IP],
    );
    expect(
      await as(
        "app_guest",
        {},
        "INSERT INTO code_requests (ip_hash, email_hash, created_at) VALUES ($1, $2, now() - interval '3 hours')",
        [ip, h()],
      ),
    ).toBe("42501");
    expect(await insert(ip, h())).toEqual([]);
    const { rows } = await owner.query(
      "SELECT created_at > now() - interval '1 minute' AS fresh FROM code_requests WHERE ip_hash = $1 ORDER BY created_at DESC LIMIT 1",
      [ip],
    );
    expect(rows[0].fresh).toBe(true);
  });

  it("only keeps hashes", async () => {
    expect(await insert("1.2.3.4", h())).toBe("23514");
    expect(await insert(h(), "ana@prueba.cr")).toBe("23514");
  });

  it("app_guest reads none, even its own", async () => {
    const ip = h();
    await insert(ip, h());
    expect(await as("app_guest", {}, "SELECT id FROM code_requests")).toBe(
      "42501",
    );
  });

  it.each(["app_user", "app_self", "app_pilot", "app_form", "app_operator"])(
    "%s neither reads nor writes them",
    async (role) => {
      expect(await as(role, {}, "SELECT 1 FROM code_requests")).toBe("42501");
      expect(
        await as(
          role,
          {},
          "INSERT INTO code_requests (ip_hash, email_hash) VALUES ($1, $2)",
          [h(), h()],
        ),
      ).toBe("42501");
    },
  );
});

describe("saveCodeRequest, the server's count first", () => {
  it("saves below both limits, and answers which one is full without writing", async () => {
    const ip = h();
    const email = h();
    for (let i = 0; i < CODE_REQUESTS_PER_EMAIL; i++)
      expect(await saveCodeRequest(ip, email, hour(), LIMITS)).toBe("saved");
    expect(await saveCodeRequest(ip, email, hour(), LIMITS)).toBe("full");
    expect(await count("email_hash", email)).toBe(CODE_REQUESTS_PER_EMAIL);
    for (let i = CODE_REQUESTS_PER_EMAIL; i < CODE_REQUESTS_PER_IP; i++)
      expect(await saveCodeRequest(ip, h(), hour(), LIMITS)).toBe("saved");
    expect(await saveCodeRequest(ip, h(), hour(), LIMITS)).toBe("full");
  });

  it("agrees with the database's limits", async () => {
    const { rows } = await owner.query(
      "SELECT app.code_requests_per_ip() AS ip, app.code_requests_per_email() AS email",
    );
    expect(rows[0]).toEqual({
      ip: CODE_REQUESTS_PER_IP,
      email: CODE_REQUESTS_PER_EMAIL,
    });
  });
});

describe("their retention", () => {
  it("the daily job deletes those over an hour old, and only those", async () => {
    const old = h();
    const fresh = h();
    await owner.query(
      "INSERT INTO code_requests (ip_hash, email_hash, created_at) VALUES ($1, $2, now() - interval '61 minutes')",
      [old, h()],
    );
    await insert(fresh, h());
    const { deleteOldCodeRequests } =
      await import("@/server/modules/signin/limit");
    expect(await deleteOldCodeRequests()).toBeGreaterThanOrEqual(1);
    expect(await count("ip_hash", old)).toBe(0);
    expect(await count("ip_hash", fresh)).toBe(1);
  });
});

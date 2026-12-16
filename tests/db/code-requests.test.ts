import { createHash, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { RESEND_AFTER } from "@/server/auth/code-step";
import { JOB_BATCH, saveCodeRequest } from "@/server/db";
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
// The address's minute, over: its rows a minute older, still inside the hour.
const age = (email: string) =>
  owner.query(
    "UPDATE code_requests SET created_at = created_at - interval '61 seconds' WHERE email_hash = $1",
    [email],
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
    for (let i = 0; i < CODE_REQUESTS_PER_EMAIL; i++) {
      expect(await insert(h(), email)).toEqual([]);
      await age(email);
    }
    expect(await insert(h(), email)).toBe("MB021");
  });

  it("refuses a second request for one address within a minute, from any IP (MB026); after it, saved", async () => {
    const email = h();
    expect(await insert(h(), email)).toEqual([]);
    expect(await insert(h(), email)).toBe("MB026");
    expect(await count("email_hash", email)).toBe(1);
    await age(email);
    expect(await insert(h(), email)).toEqual([]);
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

  it.each([
    "app_user",
    "app_self",
    "app_pilot",
    "app_form",
    "app_catalog",
    "app_operator",
  ])("%s neither reads nor writes them", async (role) => {
    expect(await as(role, {}, "SELECT 1 FROM code_requests")).toBe("42501");
    expect(
      await as(
        role,
        {},
        "INSERT INTO code_requests (ip_hash, email_hash) VALUES ($1, $2)",
        [h(), h()],
      ),
    ).toBe("42501");
  });
});

describe("saveCodeRequest, the server's count first", () => {
  it("saves below both limits, and answers which one is full without writing", async () => {
    const ip = h();
    const email = h();
    for (let i = 0; i < CODE_REQUESTS_PER_EMAIL; i++) {
      expect(await saveCodeRequest(ip, email, hour(), LIMITS)).toBe("saved");
      await age(email);
    }
    expect(await saveCodeRequest(ip, email, hour(), LIMITS)).toBe("email");
    expect(await count("email_hash", email)).toBe(CODE_REQUESTS_PER_EMAIL);
    for (let i = CODE_REQUESTS_PER_EMAIL; i < CODE_REQUESTS_PER_IP; i++)
      expect(await saveCodeRequest(ip, h(), hour(), LIMITS)).toBe("saved");
    expect(await saveCodeRequest(ip, h(), hour(), LIMITS)).toBe("ip");
  });

  it("answers soon within a minute of the address's last request, and writes nothing", async () => {
    const ip = h();
    const email = h();
    expect(await saveCodeRequest(ip, email, hour(), LIMITS)).toBe("saved");
    expect(await saveCodeRequest(ip, email, hour(), LIMITS)).toBe("soon");
    expect(await count("email_hash", email)).toBe(1);
    await age(email);
    expect(await saveCodeRequest(ip, email, hour(), LIMITS)).toBe("saved");
  });

  it("the database says how long the address waits, and nothing for one it never saw", async () => {
    const email = h();
    expect(await insert(h(), email)).toEqual([]);
    const wait = async (e: string) =>
      (
        (await as(
          "app_guest",
          {},
          "SELECT email_wait FROM app.code_requests_since($1, $2, $3)",
          [h(), e, hour()],
        )) as { email_wait: number }[]
      )[0].email_wait;
    expect(await wait(email)).toBeGreaterThan(50);
    expect(await wait(email)).toBeLessThanOrEqual(60);
    expect(await wait(h())).toBe(0);
  });

  it("agrees with the database's limits, and its minute", async () => {
    const { rows } = await owner.query(
      "SELECT app.code_requests_per_ip() AS ip, app.code_requests_per_email() AS email, app.code_request_interval() AS interval",
    );
    expect(rows[0]).toEqual({
      ip: CODE_REQUESTS_PER_IP,
      email: CODE_REQUESTS_PER_EMAIL,
      interval: RESEND_AFTER,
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

  it("takes a backlog 100 a transaction, all in one run", async () => {
    const ip = h();
    await owner.query(
      `INSERT INTO code_requests (ip_hash, email_hash, created_at)
       SELECT $1, encode(sha256(random()::text::bytea), 'hex'), now() - interval '2 hours' FROM generate_series(1, ${JOB_BATCH + 20})`,
      [ip],
    );
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "info")
      .mockImplementation((line: string) => void lines.push(line));
    try {
      const { deleteOldCodeRequests } =
        await import("@/server/modules/signin/limit");
      expect(await deleteOldCodeRequests()).toBeGreaterThanOrEqual(
        JOB_BATCH + 20,
      );
    } finally {
      spy.mockRestore();
    }
    expect(await count("ip_hash", ip)).toBe(0);
    const log = lines
      .map((l) => JSON.parse(l) as { event: string; batches?: number })
      .find((l) => l.event === "job.code_request_retention");
    expect(log?.batches).toBeGreaterThan(1);
  });
});

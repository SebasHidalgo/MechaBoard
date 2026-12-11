import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { inBatches, JOB_BATCH } from "@/server/db";
import {
  clearPilotIpHashes,
  deleteExpiredPilotRequests,
} from "@/server/modules/pilot/retention";
import { localRuntimeUrl } from "../../tools/db/runtime-role.mjs";

// /privacidad: a request is deleted 12 months after its consent, unless its shop became a client.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const runtime = new pg.Pool({
  connectionString: localRuntimeUrl(process.env.DIRECT_URL!),
});
afterAll(async () => {
  await owner.end();
  await runtime.end();
});

// A fixed clock, behind the database's: its policy lets every row below go, so the job's own 12 months decide.
const NOW = new Date("2026-10-01T15:00:00Z");
const shifted = (months: number, days: number) => {
  const d = new Date(NOW);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
};
const ipHash = `test-${randomUUID()}`;
const request = async (consentAt: Date, clientSince: Date | null = null) =>
  (
    await owner.query<{ id: string }>(
      `INSERT INTO pilot_requests
         (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash, client_since)
       VALUES ('Ñandú Muñoz (prueba)', 'Taller Ñ', '8123-4567', '1-2', $1, '1.5', $2, $3)
       RETURNING id`,
      [consentAt, ipHash, clientSince],
    )
  ).rows[0].id;
const left = async () =>
  (
    await owner.query<{ id: string }>(
      "SELECT id FROM pilot_requests WHERE ip_hash = $1 ORDER BY consent_at",
      [ipHash],
    )
  ).rows.map((r) => r.id);
afterEach(() =>
  owner.query("DELETE FROM pilot_requests WHERE ip_hash = $1", [ipHash]),
);

describe("the pilot requests' retention job", () => {
  it("deletes a request one day past its 12 months, keeps one a day short, and a client's", async () => {
    const past = await request(shifted(-12, -1));
    const short = await request(shifted(-12, 1));
    const client = await request(shifted(-24, 0), shifted(-6, 0));
    expect(await deleteExpiredPilotRequests(NOW)).toBe(1);
    const kept = await left();
    expect(kept).not.toContain(past);
    expect(kept).toEqual([client, short]);
  });

  it("run twice, deletes nothing more", async () => {
    await request(shifted(-13, 0));
    const short = await request(shifted(-11, 0));
    expect(await deleteExpiredPilotRequests(NOW)).toBe(1);
    expect(await deleteExpiredPilotRequests(NOW)).toBe(0);
    expect(await left()).toEqual([short]);
  });

  it("takes a backlog 100 at a time, all in one run", async () => {
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "info")
      .mockImplementation((line: string) => void lines.push(line));
    try {
      for (let n = 0; n < JOB_BATCH + 20; n++) await request(shifted(-13, -n));
      const short = await request(shifted(-11, 0));
      expect(await deleteExpiredPilotRequests(NOW)).toBe(JOB_BATCH + 20);
      expect(await left()).toEqual([short]);
      const logged = lines
        .map((l) => JSON.parse(l) as { event: string; batches?: number })
        .find((l) => l.event === "job.pilot_retention");
      expect(logged).toMatchObject({ deleted: JOB_BATCH + 20, batches: 2 });
    } finally {
      spy.mockRestore();
    }
  });

  it("stops a run at 50 full batches: the rest waits for the next day", async () => {
    let calls = 0;
    const full = () => Promise.resolve((calls += 1) && JOB_BATCH);
    expect(await inBatches(full)).toEqual({
      deleted: 50 * JOB_BATCH,
      batches: 50,
    });
    expect(calls).toBe(50);
  });

  it("with a clock gone ahead, still deletes nothing younger than 12 months by the database's", async () => {
    const recent = await request(new Date(Date.now() - 30 * 86_400_000));
    expect(
      await deleteExpiredPilotRequests(
        new Date(Date.now() + 3 * 365 * 86_400_000),
      ),
    ).toBe(0);
    expect(await left()).toEqual([recent]);
  });
});

// One transaction as app_job, always rolled back: its rows, or the refusal's SQLSTATE.
async function asJob(query: string, kind = "pilot_retention") {
  const c = await runtime.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE app_job");
    await c.query("SELECT set_config('app.job_kind', $1, true)", [kind]);
    return (await c.query(query)).rows;
  } catch (e) {
    return (e as { code?: string }).code;
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}

describe("app_job, the retention job's role", () => {
  it("sees an expired request's id and dates, and no younger request", async () => {
    const expired = await request(new Date("2020-01-01T00:00:00Z"));
    const young = await request(new Date());
    expect(
      await asJob(
        `SELECT id, consent_at IS NOT NULL AS dated FROM pilot_requests
         WHERE id IN ('${expired}', '${young}')`,
      ),
    ).toEqual([{ id: expired, dated: true }]);
  });

  it.each([
    "name",
    "shop",
    "whatsapp",
    "mechanics",
    "ip_hash",
    "privacy_version",
  ])("cannot read a request's %s", async (column) => {
    expect(await asJob(`SELECT ${column} FROM pilot_requests`)).toBe("42501");
  });

  it.each([
    "INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash) VALUES ('x', 'x', 'x', 'x', now(), 'x', 'x')",
    "UPDATE pilot_requests SET client_since = now()",
    "SELECT 1 FROM shops",
    "SELECT 1 FROM profiles",
    "SELECT 1 FROM memberships",
    "SELECT 1 FROM invitations",
    "SELECT 1 FROM invitation_emails",
    "SELECT 1 FROM membership_events",
    "SELECT 1 FROM form_submissions",
    "SELECT 1 FROM cantons",
    "SELECT app.pilot_requests_since('x', now())",
    "SELECT app.member_contacts()",
  ])("cannot change or read anything else: %s", async (query) => {
    expect(await asJob(query)).toBe("42501");
  });

  it("cannot delete a request younger than 12 months, nor a client's, even by naming it", async () => {
    const young = await request(new Date());
    const client = await request(
      new Date("2020-01-01T00:00:00Z"),
      new Date("2020-06-01T00:00:00Z"),
    );
    expect(
      await asJob(
        `WITH gone AS (DELETE FROM pilot_requests WHERE id IN ('${young}', '${client}') RETURNING 1)
         SELECT count(*)::int AS n FROM gone`,
      ),
    ).toEqual([{ n: 0 }]);
  });

  it("under another job's name, reaches no pilot request", async () => {
    await request(new Date("2020-01-01T00:00:00Z"));
    expect(await asJob("SELECT id FROM pilot_requests", "reminders")).toEqual(
      [],
    );
    expect(
      await asJob(
        `WITH gone AS (DELETE FROM pilot_requests RETURNING 1) SELECT count(*)::int AS n FROM gone`,
        "reminders",
      ),
    ).toEqual([{ n: 0 }]);
  });
});

// The quota needs a request's IP hash for an hour only (decision 3 of F1-K's questions).
describe("the IP hash's hour", () => {
  const born = async (ago: string) =>
    (
      await owner.query<{ id: string }>(
        `INSERT INTO pilot_requests
           (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash, created_at)
         VALUES ('Ñandú Muñoz (prueba)', 'Taller Ñ', '8123-4567', '1-2', now() - $1::interval, '1.5', $2, now() - $1::interval)
         RETURNING id`,
        [ago, ipHash],
      )
    ).rows[0].id;
  const hashOf = async (id: string) =>
    (
      await owner.query<{ ip_hash: string | null; name: string }>(
        "SELECT ip_hash, name FROM pilot_requests WHERE id = $1",
        [id],
      )
    ).rows[0];

  it("the daily job clears it once the request is past its hour, and keeps the rest of the request", async () => {
    const old = await born("61 minutes");
    const young = await born("10 minutes");
    expect(await clearPilotIpHashes()).toBeGreaterThanOrEqual(1);
    expect(await hashOf(old)).toEqual({
      ip_hash: null,
      name: "Ñandú Muñoz (prueba)",
    });
    expect((await hashOf(young)).ip_hash).toBe(ipHash);
  });

  it("clears a backlog 100 a transaction, all in one run", async () => {
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "info")
      .mockImplementation((line: string) => void lines.push(line));
    try {
      const old = await Promise.all(
        Array.from({ length: JOB_BATCH + 20 }, () => born("2 hours")),
      );
      const young = await born("10 minutes");
      expect(await clearPilotIpHashes()).toBeGreaterThanOrEqual(JOB_BATCH + 20);
      for (const id of old) expect((await hashOf(id)).ip_hash).toBeNull();
      expect((await hashOf(young)).ip_hash).toBe(ipHash);
      const log = lines
        .map((l) => JSON.parse(l) as { event: string; batches?: number })
        .find((l) => l.event === "job.pilot_ip_retention");
      expect(log?.batches).toBeGreaterThan(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("the next ones due: ids only, under that kind only", async () => {
    const old = await born("2 hours");
    const young = await born("5 minutes");
    const due = await asJob(
      "SELECT app.pilot_ip_hashes_due() AS id",
      "pilot_ip_retention",
    );
    expect(due).toContainEqual({ id: old });
    expect(due).not.toContainEqual({ id: young });
    expect(await asJob("SELECT app.pilot_ip_hashes_due()")).toBe("MB003");
    const c = await runtime.connect();
    try {
      for (const role of ["app_user", "app_guest", "app_pilot"]) {
        await c.query("BEGIN");
        await c.query(`SET LOCAL ROLE ${role}`);
        const code = await c.query("SELECT app.pilot_ip_hashes_due()").then(
          () => "ran",
          (e: { code?: string }) => e.code,
        );
        await c.query("ROLLBACK");
        expect(code).toBe("42501");
      }
    } finally {
      c.release();
    }
  });

  it("app_job, under that kind, may only empty the hash of a request past its hour", async () => {
    const old = await born("2 hours");
    const young = await born("5 minutes");
    const kind = "pilot_ip_retention";
    expect(
      await asJob(
        `UPDATE pilot_requests SET ip_hash = 'otro' WHERE id = '${old}'`,
        kind,
      ),
    ).toBe("42501");
    expect(
      await asJob(
        `UPDATE pilot_requests SET name = 'Otro' WHERE id = '${old}'`,
        kind,
      ),
    ).toBe("42501");
    expect(
      await asJob(
        `SELECT ip_hash FROM pilot_requests WHERE id = '${old}'`,
        kind,
      ),
    ).toBe("42501");
    expect(
      await asJob(
        `UPDATE pilot_requests SET ip_hash = NULL WHERE id = '${young}' RETURNING id`,
        kind,
      ),
    ).toEqual([]);
    expect(
      await asJob(
        `UPDATE pilot_requests SET ip_hash = NULL WHERE id = '${old}' RETURNING id`,
      ),
    ).toEqual([]);
  });
});

describe("the retention's migration", () => {
  const MIGRATION = readFileSync(
    "prisma/migrations/20261130120000_pilot_retention/migration.sql",
    "utf8",
  );
  // Run in a scratch schema of its own, inside a transaction that is rolled back.
  async function migrate(consents: string[]) {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE SCHEMA scratch_retention");
      await c.query("SET LOCAL search_path = scratch_retention");
      await c.query(
        "CREATE TABLE pilot_requests (consent_at timestamptz NOT NULL)",
      );
      for (const at of consents)
        await c.query(
          "INSERT INTO pilot_requests VALUES (now() + $1::interval)",
          [at],
        );
      await c.query(MIGRATION);
      return (
        await c.query(
          "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'scratch_retention' AND column_name = 'client_since'",
        )
      ).rows[0].n as number;
    } catch (e) {
      return (e as Error).message;
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }

  it("stops on a request consented in the future, saying how many, and applies nothing", async () => {
    expect(await migrate(["-1 year", "3 days", "1 month"])).toMatch(
      /^pilot_retention: 2 pilot request\(s\) have a consent date in the future, .*nothing was applied\.$/,
    );
  });

  it("adds the empty client_since when every consent is past", async () => {
    expect(await migrate(["-1 year", "-1 hour", "1 hour"])).toBe(1);
  });
});

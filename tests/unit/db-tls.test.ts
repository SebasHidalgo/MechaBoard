import { X509Certificate, createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pgSettings, prismaUrl } from "@/lib/db-tls.mjs";
import { SUPABASE_CA } from "@/lib/supabase-ca.mjs";

// Every host but this machine gets verified TLS (docs/deploy.md §5, "Encrypted connections").
const POOLER =
  "postgresql://mechaboard_runtime.abcdefghijklmnopqrst:pw@aws-0-us-west-2.pooler.supabase.com:6543/postgres";
const SESSION =
  "postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-us-west-2.pooler.supabase.com:5432/postgres";
const certs = (pem: string) =>
  pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)!;

describe("Supabase's roots", () => {
  it("are the two public ones, the 2021 root and its 2025 re-issue, and nothing private", () => {
    const roots = certs(SUPABASE_CA).map((p) => new X509Certificate(p));
    expect(roots.map((c) => c.fingerprint256)).toEqual([
      "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA",
      "5F:9B:77:95:1A:7A:A1:30:3F:9B:58:EE:A9:BF:A8:9E:35:8C:FD:C1:5F:97:86:FF:10:D4:93:0A:72:2C:9A:E2",
    ]);
    for (const c of roots) {
      expect(c.subject).toContain("CN=Supabase Root 2021 CA");
      expect(c.ca).toBe(true);
      expect(c.checkIssued(c)).toBe(true);
    }
    expect(SUPABASE_CA).not.toMatch(/PRIVATE KEY/);
  });

  // Supabase rotates its root before then; the runbook is docs/deploy.md §5, "When Supabase rotates its root".
  const DAY = 86_400_000;
  const ends = (pem: string) =>
    new Date(new X509Certificate(pem).validTo).getTime();
  const ending = (pem: string, now: number) =>
    certs(pem).filter((p) => ends(p) - now < 90 * DAY);

  it("the reminder catches a root 89 days from its end, not 91", () => {
    const [root] = certs(SUPABASE_CA);
    expect(ending(root, ends(root) - 89 * DAY)).toHaveLength(1);
    expect(ending(root, ends(root) - 91 * DAY)).toEqual([]);
  });

  it("have more than 90 days left each", () => {
    expect(ending(SUPABASE_CA, Date.now())).toEqual([]);
  });
});

describe("the database connection's settings", () => {
  it.each([
    "postgresql://mechaboard_runtime:pw@127.0.0.1:25322/postgres",
    "postgresql://postgres:pw@localhost:25339/mechaboard_test",
    "postgresql://postgres:pw@[::1]:5432/postgres",
  ])("add no TLS on this machine: %s", (url) => {
    expect(pgSettings(url)).toEqual({ connectionString: url });
  });

  it("add TLS for any other host, verifying Supabase's roots and the host name", () => {
    const s = pgSettings(POOLER);
    expect(s.connectionString).toBe(POOLER);
    expect(s.ssl).toMatchObject({ ca: SUPABASE_CA, rejectUnauthorized: true });
    // Node's default check of the host name; no override that would skip it.
    expect(s.ssl).not.toHaveProperty("checkServerIdentity");
  });

  it("take sslmode=verify-full, and leave it out of the address the driver reads", () => {
    const s = pgSettings(`${POOLER}?sslmode=verify-full`);
    expect(s.connectionString).toBe(POOLER);
    expect(s.ssl).toMatchObject({ ca: SUPABASE_CA, rejectUnauthorized: true });
  });

  // node-postgres lets TLS words in the address override the settings, so none may ask for less.
  it.each([
    "sslmode=disable",
    "sslmode=allow",
    "sslmode=prefer",
    "sslmode=require",
    "sslmode=verify-ca",
    "sslmode=no-verify",
    "ssl=false",
    "sslrootcert=system",
    "uselibpqcompat=true",
    "sslaccept=accept_invalid_certs",
  ])("refuse a hosted address that asks for less: %s", (param) => {
    expect(() => pgSettings(`${POOLER}?${param}`)).toThrow(
      /aws-0-us-west-2\.pooler\.supabase\.com.*verifies/,
    );
  });

  it("report each verified connection to whoever asks", () => {
    const seen: string[] = [];
    const s = pgSettings(POOLER, { onVerified: (host) => seen.push(host) });
    const check = (
      s.ssl as {
        checkServerIdentity: (host: string, cert: object) => Error | undefined;
      }
    ).checkServerIdentity;
    const cert = {
      subject: { CN: "*.pooler.supabase.com" },
      subjectaltname: "DNS:*.pooler.supabase.com",
    };
    expect(check("aws-0-us-west-2.pooler.supabase.com", cert)).toBeUndefined();
    expect(check("db.evil.example", cert)).toBeInstanceOf(Error);
    expect(seen).toEqual(["aws-0-us-west-2.pooler.supabase.com"]);
  });
});

describe("Prisma's address for its migrations", () => {
  it("is unchanged on this machine", () => {
    const url = "postgresql://postgres:pw@127.0.0.1:25322/postgres";
    expect(prismaUrl(url)).toBe(url);
    expect(prismaUrl(undefined)).toBeUndefined();
  });

  it("verifies Supabase's roots and the host name for any other host", () => {
    const u = new URL(prismaUrl(SESSION)!);
    expect(u.searchParams.get("sslmode")).toBe("require");
    expect(u.searchParams.get("sslaccept")).toBe("strict");
    expect(readFileSync(u.searchParams.get("sslcert")!, "utf8")).toBe(
      SUPABASE_CA,
    );
    expect(`${u.protocol}//${u.host}${u.pathname}`).toBe(
      "postgresql://aws-0-us-west-2.pooler.supabase.com:5432/postgres",
    );
  });

  it("never trusts a root file someone else left in its place", () => {
    const hash = createHash("sha256").update(SUPABASE_CA).digest("hex");
    writeFileSync(
      join(tmpdir(), `mechaboard-supabase-ca-${hash.slice(0, 12)}.pem`),
      "-----BEGIN CERTIFICATE-----\nnot Supabase\n-----END CERTIFICATE-----\n",
    );
    const u = new URL(prismaUrl(SESSION)!);
    expect(readFileSync(u.searchParams.get("sslcert")!, "utf8")).toBe(
      SUPABASE_CA,
    );
  });

  it("refuses a hosted address that asks for less", () => {
    expect(() => prismaUrl(`${SESSION}?sslmode=disable`)).toThrow(/verifies/);
  });
});

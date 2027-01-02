import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bootstrapFindings, fileFindings } from "../../tools/deploy/brake.mjs";
import { statements } from "../../tools/deploy/statements.mjs";

const whys = (sql: string, made?: Set<string>) =>
  fileFindings(sql, made).map((f) => f.why);

describe("cutting SQL into statements", () => {
  it("keeps what strings, names, bodies and nested comments hold in one piece", () => {
    const sql = [
      "-- DELETE FROM a;",
      "SELECT ';', E'it\\'s; fine', \"odd;name\" /* one /* two; */ ; */;",
      "DO $x$ BEGIN PERFORM $$;$$; END $x$;",
    ].join("\n");
    expect(statements(sql).map((s) => s.line)).toEqual([2, 3]);
  });

  it("reads the same words as the same statement, whatever their spacing, case and comments", () => {
    const [a] = statements("UPDATE t\n  SET a = 1 -- why\n;");
    const [b, c] = statements("update t set a=1; update t set a = 2;");
    expect(a.text).toBe(b.text);
    expect(a.text).not.toBe(c.text);
  });

  it.each([
    "SELECT 'open",
    "DO $$ BEGIN",
    "/* open",
    'SELECT "open',
    "\\copy t",
  ])("refuses what it cannot read: %s", (sql) => {
    expect(() => statements(sql)).toThrow();
    expect(whys(sql)).toEqual([expect.stringMatching(/no se puede leer/)]);
  });
});

describe("the brake on a migration", () => {
  it.each([
    ["CREATE TABLE t (id int PRIMARY KEY, a text DEFAULT 'x');"],
    ['CREATE UNIQUE INDEX "i" ON "t"("a") WHERE (a IS NOT NULL);'],
    ["CREATE TYPE \"k\" AS ENUM ('a', 'b'); ALTER TYPE \"k\" ADD VALUE 'c';"],
    ['ALTER TABLE "t" ADD COLUMN "b" int NOT NULL DEFAULT 0;'],
    ["ALTER TABLE t ADD COLUMN c uuid DEFAULT gen_random_uuid();"],
    [
      "ALTER TABLE t ADD CONSTRAINT f FOREIGN KEY (a) REFERENCES u(id) ON DELETE CASCADE ON UPDATE CASCADE;",
    ],
    ["ALTER TABLE t ADD CONSTRAINT c CHECK (a <> '') NOT VALID;"],
    ["ALTER TABLE t VALIDATE CONSTRAINT c, DROP CONSTRAINT d;"],
    [
      "ALTER TABLE t ALTER COLUMN a SET DEFAULT 1, ALTER a DROP DEFAULT, ALTER a SET NOT NULL, ALTER a DROP NOT NULL;",
    ],
    ["ALTER TABLE t ENABLE ROW LEVEL SECURITY;"],
    ["DROP INDEX i; DROP POLICY IF EXISTS p ON t; DROP FUNCTION f(int);"],
    ["GRANT SELECT, DELETE ON t TO r; REVOKE TRUNCATE ON t FROM r;"],
    // A function's body runs when something calls it, not as it is defined.
    [
      "CREATE OR REPLACE FUNCTION f() RETURNS void LANGUAGE sql AS $$ DELETE FROM t $$;",
    ],
    // A new table has no rows of before.
    ["CREATE TABLE n (a int); INSERT INTO n (a) SELECT a FROM t;"],
    [
      "DO $$ DECLARE n int; BEGIN SELECT count(*) INTO n FROM t; IF n > 0 THEN RAISE EXCEPTION 'update or delete % rows', n; END IF; END $$;",
    ],
    [
      "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM t WHERE a = '') THEN ALTER TABLE t VALIDATE CONSTRAINT c; END IF; END $$;",
    ],
  ])("lets through: %s", (sql) => {
    expect(whys(sql)).toEqual([]);
  });

  it.each([
    ["DELETE FROM t;", /^DELETE en t$/],
    ['UPDATE "public"."t" SET a = 1;', /^UPDATE en t$/],
    ["TRUNCATE t;", /^TRUNCATE en t$/],
    ["DROP TABLE IF EXISTS t;", /^DROP en t$/],
    ["ALTER TABLE t DROP COLUMN a;", /borra la columna t\.a/],
    ["ALTER TABLE t ADD COLUMN b int, DROP a;", /borra la columna t\.a/],
    ["ALTER TABLE t DROP COLUMN IF EXISTS a;", /borra la columna t\.a/],
    ["ALTER TABLE t ALTER COLUMN a TYPE varchar(3);", /cambia el tipo.* t\.a/],
    ["ALTER TABLE t ALTER a SET DATA TYPE date;", /cambia el tipo.* t\.a/],
    ["ALTER TABLE t DROP CONSTRAINT c CASCADE;", /CASCADE/],
    ["DROP TYPE k CASCADE;", /CASCADE/],
    ["DROP FUNCTION f(int) CASCADE;", /CASCADE/],
    ["ALTER TABLE t DISABLE TRIGGER g;", /no conoce/],
    ["ALTER TABLE t DISABLE ROW LEVEL SECURITY;", /no conoce/],
    ["ALTER TABLE t RENAME COLUMN a TO b;", /no conoce/],
    ["ALTER TABLE t ADD COLUMN b int DEFAULT app.purge();", /llamada a purge/],
    // Its triggers may write the rows beside it.
    ["INSERT INTO t (a) VALUES (1);", /INSERT en t, que ya existe/],
    [
      "CREATE TABLE IF NOT EXISTS n (a int); INSERT INTO n VALUES (1);",
      /INSERT en n, que ya existe/,
    ],
    [
      "CREATE TABLE n (a int); INSERT INTO n SELECT app.purge();",
      /llamada a purge/,
    ],
    [
      "CREATE TABLE n (a int); INSERT INTO n WITH d AS (DELETE FROM t RETURNING a) SELECT a FROM d;",
      /hace algo más/,
    ],
    ["WITH d AS (DELETE FROM t RETURNING a) SELECT * FROM d;", /no conoce/],
    ["SELECT app.purge();", /no conoce/],
    ["CREATE TABLE n AS SELECT app.purge();", /no conoce/],
    ["CREATE EXTENSION x;", /no conoce/],
    ["CREATE RULE r AS ON INSERT TO t DO DELETE FROM u;", /no conoce/],
    ["MERGE INTO t USING u ON true WHEN MATCHED THEN DELETE;", /no conoce/],
    ["COPY t FROM stdin;", /no conoce/],
    ["CALL p();", /no conoce/],
    ["COMMIT;", /no conoce/],
    ["VACUUM FULL t;", /no conoce/],
    ["DO $$ BEGIN DELETE FROM t; END $$;", /bloque DO con DELETE/],
    ["DO $$ BEGIN EXECUTE 'DROP ' || 'TABLE t'; END $$;", /DO con EXECUTE/],
    ["DO $$ BEGIN PERFORM app.purge(); END $$;", /DO con PERFORM/],
    [
      "DO $$ DECLARE n int; BEGIN n := app.purge(); END $$;",
      /DO con una llamada a purge/,
    ],
    [
      'DO $$ DECLARE n int; BEGIN SELECT "purge"() INTO n; END $$;',
      /DO con una llamada a purge/,
    ],
    ["DO $$ BEGIN ALTER TABLE t DROP COLUMN a; END $$;", /DO con ALTER/],
    ["DO LANGUAGE plperl $$ unlink 'x' $$;", /no conoce/],
    ["DO $$ BEGIN 'open END $$;", /DO que no se puede leer/],
  ])("stops: %s", (sql, why) => {
    const found = whys(sql);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(why);
  });

  it("names the line, and every reason of a file", () => {
    expect(
      fileFindings("-- a\nDELETE FROM t;\n\nUPDATE t\nSET a = 1;\n").map(
        (f) => f.line,
      ),
    ).toEqual([2, 4]);
  });

  it("knows the tables an earlier pending migration made", () => {
    const made = new Set<string>();
    fileFindings("CREATE TABLE n (a int);", made);
    expect(whys("INSERT INTO n VALUES (1);", made)).toEqual([]);
  });
});

describe("the brake on the bootstrap", () => {
  const file = (version: string, body: string) =>
    `BEGIN;\nSELECT set_config('app.bootstrap_version', '${version}', true);\n${body}\nCOMMIT;\n`;
  const KEY = (does: string) =>
    `CREATE OR REPLACE FUNCTION app.key(a text) RETURNS text LANGUAGE sql AS $$ SELECT app.inner(a) $$;
CREATE OR REPLACE FUNCTION app.inner(a text) RETURNS text LANGUAGE sql AS $$ SELECT ${does} $$;`;
  const REPAIR = "UPDATE t SET k = app.key(a) WHERE k <> app.key(a);";
  const was = file("20260101000000", `${KEY("a")}\n${REPAIR}`);

  it("lets through what that database already ran, word for word", () => {
    const now = file(
      "20260102000000",
      `${KEY("a")}\n-- moved\nCREATE OR REPLACE FUNCTION app.other() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;\n  ${REPAIR}`,
    );
    expect(bootstrapFindings(now, was)).toEqual([]);
  });

  it("stops at a statement over rows that is new or changed", () => {
    const now = file("20260102000000", `${KEY("a")}\nUPDATE t SET k = '';`);
    expect(bootstrapFindings(now, was)).toEqual([
      { line: 5, why: "UPDATE en t" },
    ]);
  });

  it("stops at a known one when a function it reaches changed", () => {
    const now = file("20260102000000", `${KEY("lower(a)")}\n${REPAIR}`);
    expect(bootstrapFindings(now, was)).toEqual([
      { line: 5, why: "UPDATE en t, y cambió app.inner" },
    ]);
  });

  it("knows nothing when it can't tell what ran there last", () => {
    expect(bootstrapFindings(was, null)).toEqual([
      { line: 5, why: "UPDATE en t" },
    ]);
  });
});

// What the brake would have stopped since the first migration (docs/deploy.md §5.15): a change here is a change of the brake.
describe("the brake on this repository's history", () => {
  const migrations = readdirSync("prisma/migrations").filter((m) =>
    /^\d{14}_/.test(m),
  );
  // Later ones answer for themselves on their own pull request.
  const LAST = "20270110220500_privacy_version_1_16";

  it("stops at these migrations, and lets the others through", () => {
    const stopped = migrations
      .filter((m) => m <= LAST)
      .filter(
        (m) =>
          whys(readFileSync(`prisma/migrations/${m}/migration.sql`, "utf8"))
            .length,
      );
    expect(stopped.map((m) => m.slice(15))).toEqual([
      "canton_codes",
      "profile_email_backfill",
      "invitation_rules",
      "field_rules",
      "vehicle_catalog",
      "customer_search",
      "account_halves",
      "phone_line_id_checks",
      "vehicle_type",
      "drop_vehicle_kind",
      "reception_belongings",
      "drop_catalog_families",
      "staff_record",
      "required_steps",
      "landline_whatsapp",
      "estimated_date_link_acceptance",
      "erased_reception_lines",
    ]);
  });

  it("finds nothing in the lockdown", () => {
    expect(whys(readFileSync("prisma/sql/lockdown.sql", "utf8"))).toEqual([]);
  });

  it("reads the whole bootstrap, and stops a database that never ran it", () => {
    const sql = readFileSync("prisma/sql/bootstrap.sql", "utf8");
    expect(bootstrapFindings(sql, sql)).toEqual([]);
    const fresh = bootstrapFindings(sql, null).map((f) => f.why);
    expect(fresh).toEqual(
      expect.arrayContaining(["UPDATE en customers", "UPDATE en vehicles"]),
    );
  });
});

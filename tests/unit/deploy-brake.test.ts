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
    // What Postgres reads another way: a lone \r ends a comment, a string may go on in the next line, a name may be in code.
    "SELECT 1; -- a\rDELETE FROM t;",
    "SELECT 1;\u000bDELETE FROM t;",
    "SELECT\u00a01;",
    "SELECT 1; \ufeffSELECT 2;",
    "\u0130NSERT INTO t VALUES (1);",
    "SELECT E'a'\n'\\'; DELETE FROM t; --';",
    'DROP POLICY U&"\\0070" ON t;',
    "SELECT u&'x';",
  ])("refuses what it cannot read: %j", (sql) => {
    expect(() => statements(sql)).toThrow();
    expect(whys(sql)).toEqual([expect.stringMatching(/no se puede leer/)]);
  });

  it("reads other scripts inside a string, a comment or a name", () => {
    expect(whys("COMMENT ON TABLE t IS 'Diseño'; -- é")).toEqual([]);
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
    ['ALTER TABLE "t" RENAME CONSTRAINT "a" TO "b";'],
    ["CREATE TABLE n (a text CHECK (a LIKE 'x%'));"],
    ["DROP INDEX i; DROP POLICY IF EXISTS p ON t; DROP FUNCTION f(int);"],
    ["GRANT SELECT, DELETE ON t TO r; REVOKE TRUNCATE ON t FROM r;"],
    [
      "CREATE TABLE n (a int DEFAULT 1 CHECK (a > 0), b varchar(5), c character varying(5), d numeric(3, 2), e timestamptz(3) DEFAULT CURRENT_TIMESTAMP(3), UNIQUE (a, b), PRIMARY KEY (a), CONSTRAINT f FOREIGN KEY (a) REFERENCES public.link(id) ON DELETE SET NULL (a));",
    ],
    ["ALTER TABLE t ADD COLUMN c int REFERENCES link(id);"],
    ["CREATE INDEX i ON t USING gin (a) WHERE (lower(b) = 'x');"],
    [
      "DO $$ DECLARE n int := 0; BEGIN FOR n IN SELECT a FROM t LOOP n := n + 1; EXIT WHEN n > 9; END LOOP; EXCEPTION WHEN others THEN RAISE; END $$;",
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
    // A function of ours runs for each row wherever a column, a rule or an index names it.
    [
      "ALTER TABLE t ADD COLUMN b int GENERATED ALWAYS AS (app.purge()) STORED;",
      /llamada a purge/,
    ],
    ["ALTER TABLE t ADD CHECK (app.purge());", /llamada a purge/],
    ["ALTER TABLE t ADD CONSTRAINT c CHECK (purge(a));", /llamada a purge/],
    ["ALTER TABLE t ALTER a SET DEFAULT app.purge();", /llamada a purge/],
    ["CREATE INDEX i ON t (app.purge(a));", /llamada a purge/],
    ["CREATE INDEX i ON ONLY t (a) WHERE (purge(a));", /llamada a purge/],
    ["CREATE TABLE n (a int DEFAULT app.purge());", /llamada a purge/],
    [
      "CREATE TABLE n (a int CHECK (pg_catalog.lower(a) = ''));",
      /llamada a lower/,
    ],
    [
      "CREATE TABLE n (a int DEFAULT set_config('search_path', 'x', false));",
      /llamada a set_config/,
    ],
    // Code in a migration could run on the rows it writes next: it goes in the bootstrap.
    [
      "CREATE FUNCTION public.lower(varchar) RETURNS text LANGUAGE sql AS $$ SELECT 1 $$;",
      /no conoce/,
    ],
    [
      "CREATE TRIGGER g BEFORE INSERT ON n FOR EACH ROW EXECUTE FUNCTION app.purge();",
      /no conoce/,
    ],
    ["CREATE POLICY p ON t USING (app.purge());", /no conoce/],
    // A name with a dot of its own is another table's.
    ['CREATE TABLE "public.u" (a int);', /no conoce/],
    ['ALTER TABLE "a b" ADD COLUMN c int;', /no conoce/],
    ["ALTER TABLE x.y.z ADD COLUMN c int;", /no conoce/],
    ["REASSIGN OWNED BY a TO b;", /no conoce/],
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
    ["CREATE TABLE n (b int, LIKE t INCLUDING ALL);", /no conoce/],
    ["CREATE TABLE n (a int) INHERITS (t);", /no conoce/],
    // Postgres renames a table this way too.
    ["ALTER INDEX customers RENAME TO old;", /no conoce/],
    ["ALTER TABLE t ENABLE ROW LEVEL SECURITY DROP a;", /no conoce/],
    ["DO $$ BEGIN NULL; END $$ LANGUAGE plperl;", /no conoce/],
    ["DO $$ DECLARE a int; BEGIN a int; END $$;", /DO con «a»/],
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
    [
      "DO $$ BEGIN ALTER TABLE t VALIDATE CONSTRAINT c, DROP a; END $$;",
      /DO con ALTER/,
    ],
    ["DO $$ BEGIN REASSIGN OWNED BY a TO b; END $$;", /DO con REASSIGN/],
    ["DO $$ BEGIN x; END $$;", /DO con «x»/],
    ["DO $$ BEGIN NULL; checkpoint; END $$;", /DO con «checkpoint»/],
    ["DO LANGUAGE plperl $$ unlink 'x' $$;", /no conoce/],
    ["DO $$ BEGIN 'open END $$;", /DO que no se puede leer/],
  ])("stops: %s", (sql, why) => {
    const found = whys(sql);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(why);
  });

  // Each of these words alone is enough to stop a block that should only read.
  it.each(
    "insert update delete truncate merge drop create alter execute perform call copy grant revoke refresh lock set reset do import security comment cluster reindex reassign vacuum analyze notify listen commit rollback discard prepare load nextval setval set_config".split(
      " ",
    ),
  )("stops a DO block and an INSERT that say %s", (w) => {
    expect(whys(`DO $$ BEGIN IF true THEN ${w} x; END IF; END $$;`)).toEqual([
      `un bloque DO con ${w.toUpperCase()}`,
    ]);
    expect(
      whys(`CREATE TABLE n (a int); INSERT INTO n SELECT 1 ${w} x;`),
    ).toEqual(["un INSERT en n que hace algo más"]);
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

  it("sees that function through a body's spacing, its comments and its strings", () => {
    const calls = (by: string, does: string) =>
      file(
        "20260101000000",
        `CREATE OR REPLACE FUNCTION app.outer() RETURNS int LANGUAGE plpgsql AS $$ BEGIN ${by} END $$;
CREATE OR REPLACE FUNCTION app.inner() RETURNS int LANGUAGE sql AS $$ SELECT ${does} $$;
SELECT app.outer();`,
      );
    for (const by of [
      "RETURN app /* x */ . -- y\n inner ();",
      'RETURN "app"."inner"();',
      "EXECUTE 'SELECT APP.\"inner\" ()';",
    ]) {
      expect(bootstrapFindings(calls(by, "2"), calls(by, "1"))).toEqual([
        {
          line: expect.any(Number),
          why: expect.stringMatching(/cambió app\.inner$/),
        },
      ]);
      expect(bootstrapFindings(calls(by, "1"), calls(by, "1"))).toEqual([]);
    }
  });

  it("lets its functions, triggers and policies through, in schema app alone", () => {
    const now = (sql: string) =>
      bootstrapFindings(file("20260102000000", sql), was);
    expect(
      now(
        "CREATE OR REPLACE FUNCTION app.f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN DELETE FROM t; END $$; CREATE TRIGGER g BEFORE UPDATE ON t FOR EACH ROW EXECUTE FUNCTION app.f(); CREATE POLICY p ON t USING (app.f());",
      ),
    ).toEqual([]);
    for (const name of ["f", "public.lower", '"app.f"', "pg_catalog.now"])
      expect(
        now(
          `CREATE FUNCTION ${name}() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;`,
        ),
      ).toHaveLength(1);
  });

  it("tells a quoted name from the word, which may be Postgres' own", () => {
    const by = (who: string) =>
      file("20260102000000", `UPDATE t SET a = '' WHERE ${who} = 'x';`);
    expect(bootstrapFindings(by("user"), by('"user"'))).toHaveLength(1);
    expect(bootstrapFindings(by("user"), by("USER"))).toEqual([]);
    const all = (t: string) => file("20260102000000", `DELETE FROM ${t};`);
    expect(bootstrapFindings(all("names"), all('"s"'))).toHaveLength(1);
  });

  it.each(["BEGIN;", "COMMIT;"])("stops at a %s in the middle", (end) => {
    expect(
      bootstrapFindings(file("20260102000000", `${end}\nSELECT 1;`), was)[0],
    ).toEqual({ line: 3, why: expect.stringMatching(/no conoce/) });
  });

  it("takes no table as new: the bootstrap runs again over its rows", () => {
    expect(
      bootstrapFindings(
        file(
          "20260102000000",
          "CREATE TABLE n (a int); INSERT INTO n VALUES (1);",
        ),
        was,
      ),
    ).toEqual([{ line: 3, why: "INSERT en n, que ya existe" }]);
  });

  it("stops at a body it can't read", () => {
    expect(
      bootstrapFindings(
        file(
          "20260102000000",
          "CREATE FUNCTION app.f() RETURNS int LANGUAGE sql AS $$ SELECT 'open $$;",
        ),
        was,
      ),
    ).toEqual([{ line: 1, why: expect.stringMatching(/no se puede leer/) }]);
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

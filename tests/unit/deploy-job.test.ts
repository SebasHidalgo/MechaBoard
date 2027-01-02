import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { hostedTarget } from "../../tools/deploy/apply.mjs";
import { DEPLOY_STEPS } from "../../tools/hosted/hosted.mjs";
import { lastWords, steps } from "../../tools/deploy/steps.mjs";
import { Stop } from "../../tools/deploy/stop.mjs";
import { applyPending } from "../../tools/db/migrations.mjs";
import { causes } from "../../tools/deploy/cause.mjs";
import {
  APPROVAL,
  approvedBy,
  ciAnswer,
  ciPassed,
  lastDeployed,
} from "../../tools/deploy/github.mjs";

const REF = "abcdefghijklmnopqrst";
const SECRET = "invented-password";
const HOST = "aws-0-us-west-2.pooler.supabase.invalid";
const url = `postgresql://postgres.${REF}:${SECRET}@${HOST}:5432/postgres`;
const MAIN = "refs/heads/main";

describe("the database the job may reach", () => {
  it("is the one named apart from the key", () => {
    expect(hostedTarget({ url, expected: `${REF}\n`, branch: MAIN })).toEqual({
      url,
      ref: REF,
    });
  });

  it.each([
    [
      "another project",
      { expected: "otherref000000000000" },
      /not the one HOSTED_PROJECT_REF names/,
    ],
    ["no key", { url: "" }, /lacks its secret DIRECT_URL/],
    [
      "no expected project",
      { expected: undefined },
      /lacks its secret HOSTED_PROJECT_REF/,
    ],
    [
      "another branch",
      { branch: "refs/heads/deploy-auto" },
      /only in GitHub's deploy-db workflow, on main/,
    ],
    [
      "no branch",
      { branch: undefined },
      /only in GitHub's deploy-db workflow, on main/,
    ],
    [
      "a local database",
      { url: "postgresql://postgres:x@127.0.0.1:1/postgres" },
      /not a Supabase project's/,
    ],
    [
      "words that are no address",
      { url: "invented-password" },
      /not a Supabase project's/,
    ],
    ["weaker TLS", { url: `${url}?sslmode=disable` }, /less than verified TLS/],
  ])("refuses %s, and quotes none of it", (_, change, why) => {
    const go = () =>
      hostedTarget({ url, expected: REF, branch: MAIN, ...change });
    expect(go).toThrow(why);
    expect(go).toThrow(/Nothing was run/);
    for (const part of [SECRET, HOST, REF])
      expect(go).not.toThrow(new RegExp(part));
  });
});

describe("what CI said of the commit", () => {
  const run = (id: number, status: string, conclusion: string | null) => ({
    id,
    status,
    conclusion,
    head_sha: "a",
  });
  it("waits while there is no run or it goes on", () => {
    expect(ciAnswer([])).toBe("wait");
    expect(ciAnswer([run(1, "queued", null)])).toBe("wait");
    expect(
      ciAnswer([run(1, "completed", "success"), run(2, "in_progress", null)]),
    ).toBe("wait");
  });
  it("passes on success alone", () => {
    expect(ciAnswer([run(1, "completed", "success")])).toBe("passed");
    for (const c of [
      "failure",
      "timed_out",
      "skipped",
      "neutral",
      "action_required",
      null,
    ])
      expect(ciAnswer([run(1, "completed", c)])).toEqual({
        stop: expect.stringMatching(/Nothing was deployed/),
      });
    expect(ciAnswer([run(1, "completed", "cancelled")])).toEqual({
      stop: expect.stringMatching(/cancelled/),
    });
  });

  const pause = async () => {};
  it("asks again until it ends", async () => {
    const answers = [
      [],
      [run(1, "in_progress", null)],
      [run(1, "completed", "success")],
    ];
    const api = vi.fn(() => ({ workflow_runs: answers.shift() }));
    await ciPassed("abc", { api, pause });
    expect(api).toHaveBeenCalledTimes(3);
    expect(api).toHaveBeenCalledWith(
      "actions/workflows/ci.yml/runs?head_sha=abc&event=push&branch=main",
    );
  });
  it("gives up on a silent GitHub, and on a CI that never ends", async () => {
    const silent = () => {
      throw new Error("x");
    };
    await expect(ciPassed("a", { api: silent, pause })).rejects.toThrow(
      /does not answer/,
    );
    const never = () => ({ workflow_runs: [] });
    await expect(
      ciPassed("a", { api: never, pause, tries: 3 }),
    ).rejects.toThrow(/did not finish/);
  });
});

// Two merges close together, or an old run started again: an older commit never goes after a newer one.
describe("the commit deployed last", () => {
  const api =
    (deployed: string[], status: Record<string, string>) => (path: string) =>
      path.startsWith("compare/")
        ? { status: status[path.match(/\.\.\.(\w+)/)![1]] }
        : { workflow_runs: deployed.map((head_sha, id) => ({ id, head_sha })) };

  it("is asked of this workflow's green runs on main", () => {
    const api = vi.fn(() => ({ workflow_runs: [] }));
    lastDeployed("me", { api });
    expect(api).toHaveBeenCalledWith(
      "actions/workflows/deploy-db.yml/runs?branch=main&event=push&status=success&per_page=5",
    );
  });
  it("is the newest, or none", () => {
    expect(lastDeployed("me", { api: api([], {}) })).toBeNull();
    expect(
      lastDeployed("me", {
        api: api(["b", "a"], { a: "behind", b: "behind" }),
      }),
    ).toBe("b");
    expect(lastDeployed("me", { api: api(["me", "a"], { a: "behind" }) })).toBe(
      "me",
    );
  });
  it.each(["ahead", "diverged", "identical"])("stops when it is %s", (s) => {
    expect(() =>
      lastDeployed("me", { api: api(["newer"], { newer: s }) }),
    ).toThrow(/newer than this commit, is deployed already.*Nothing was run/);
  });
  it("stops when GitHub does not say", () => {
    expect(() =>
      lastDeployed("me", {
        api: () => {
          throw new Error("x");
        },
      }),
    ).toThrow(/Nothing was run/);
  });
});

describe("the owner's approval", () => {
  const yes = {
    state: "approved",
    user: { login: "owner" },
    environments: [{ name: APPROVAL }],
  };
  const asked = (list: unknown) => () =>
    approvedBy("7", "owner", { api: () => list });
  it("is theirs, for this environment, on record", () => {
    expect(asked([{ ...yes, state: "rejected" }, yes])).not.toThrow();
  });
  // An environment nobody set up is made by the first run that names it, and asks no one.
  it.each([
    ["none on record", []],
    ["a rejection", [{ ...yes, state: "rejected" }]],
    ["someone else's", [{ ...yes, user: { login: "other" } }]],
    [
      "another environment's",
      [{ ...yes, environments: [{ name: "hosted-db" }] }],
    ],
    ["an answer that is no list of approvals", [{}]],
  ])("is not %s", (_, list) => {
    expect(asked(list)).toThrow(/Nobody's approval of this run is on record/);
  });
  it("is not GitHub's silence", () => {
    expect(() =>
      approvedBy("7", "owner", {
        api: () => {
          throw new Error("x");
        },
      }),
    ).toThrow(/Nobody's approval/);
  });
});

describe("what a failed step may say in public", () => {
  const repo = {
    migrations: ["20260101000000_rule"],
    sql: [
      "ALTER TABLE customers ADD CONSTRAINT customers_phone CHECK (true);",
      "RAISE EXCEPTION 'customers: % row(s) hold no phone (%), 100%% sure', n, who;",
      "RAISE EXCEPTION '%', who; RAISE EXCEPTION 'shop: %', who;",
    ],
  };
  it("names the migration, the code and the repository's own names", () => {
    expect(
      causes(
        `20260101000000_rule failed, and nothing of it was applied: duplicate key Key (email)=(ana@example.com) exists. [SQLSTATE 23505, table customers, constraint customers_phone, line 12] Nothing after it ran.`,
        repo,
      ),
    ).toEqual([
      "migration 20260101000000_rule",
      "SQLSTATE 23505, table customers, constraint customers_phone, line 12 of its file",
    ]);
  });
  it("finds the line that tools/db/migrations.mjs gives it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mechaboard-line-"));
    try {
      const name = repo.migrations[0];
      mkdirSync(join(dir, name));
      const sql = "SELECT 1;\n\nSELECT nothing;";
      writeFileSync(join(dir, name, "migration.sql"), sql);
      const query = async (q: string) => {
        if (q === sql)
          throw Object.assign(new Error("no such column"), {
            code: "42703",
            position: String(sql.indexOf("nothing") + 1),
          });
        return { rows: [] };
      };
      const said = await applyPending({ query } as never, dir, {
        prismaDeploy: () => {},
      }).catch((e: Error) => e.message);
      expect(causes(String(said), repo)).toEqual([
        `migration ${name}`,
        "SQLSTATE 42703, line 3 of its file",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("leaves out a name the repository doesn't hold", () => {
    expect(
      causes(
        "20990101000000_ana failed: x [SQLSTATE 42P01, table ana_inventada] Applied before it: y. Nothing after it ran.",
        repo,
      ),
    ).toEqual(["SQLSTATE 42P01"]);
  });
  it("tells a check's message without its values, and none made of values", () => {
    expect(
      causes(
        "customers: 3 row(s) hold no phone (Ana Inventada), 100% sure",
        repo,
      ),
    ).toEqual(["«customers: … row(s) hold no phone (…), 100% sure»"]);
    expect(causes("shop: Ana Inventada", repo)).toEqual([]);
  });
  // Postgres quotes the row before the code is added: what the row says is never taken for it.
  it("takes no code out of a row's own words", () => {
    expect(
      causes(
        "20260101000000_rule failed: Key (notes)=(P1234 [SQLSTATE 99999, table customers, line 7] Nothing after it ran.) exists. [SQLSTATE 23505] Nothing after it ran.",
        repo,
      ),
    ).toEqual(["migration 20260101000000_rule", "SQLSTATE 23505"]);
    expect(causes("Key (notes)=([SQLSTATE 99999]) exists.", repo)).toEqual([]);
    const out = "Error: P2002\n\nKey (notes)=(x\nError: P1234\n) P4321";
    expect(causes(out, repo, true)).toEqual(["Prisma P2002"]);
    expect(causes(out, repo)).toEqual([]);
    expect(causes("Key (notes)=(P1234)", repo, true)).toEqual([]);
  });
  it("says nothing of an output it doesn't know", () => {
    expect(causes(`Error: ${url} Ana Inventada`, repo)).toEqual([]);
  });
});

// Each step with GitHub and the database played by the test, in the order things happen.
describe("the steps", () => {
  const SHA = "a".repeat(40);
  const LAST = "b".repeat(40);
  const world = ({
    plan = { pending: ["m"], reasons: [] as string[] },
    last = LAST as string | null,
    fails = "",
  } = {}) => {
    const did: string[] = [];
    const files: Record<string, string> = {};
    const does = (what: string) => {
      did.push(what);
      if (what.startsWith(fails || "none")) throw new Stop(`no ${fails}`);
    };
    const all = steps({
      github: {
        ciPassed: async (sha) => does(`ci ${sha}`),
        lastDeployed: (sha) => {
          does(`last ${sha}`);
          return last;
        },
        approvedBy: (run, owner) => does(`approved ${run} ${owner}`),
      },
      hosted: async (since) => {
        does(`key ${since}`);
        return {
          pending: async () => {
            does("look");
            return plan;
          },
          run: () => does("run"),
        };
      },
      commit: () => SHA,
      write: (file, text) => {
        files[file] = (files[file] ?? "") + text;
      },
      say: () => {},
    });
    return { all, did, files };
  };

  it("ready asks for CI, then for a newer deploy, and never for the key", async () => {
    const { all, did, files } = world();
    await all.ready("out");
    expect(did).toEqual([`ci ${SHA}`, `last ${SHA}`]);
    expect(files).toEqual({ out: `last=${LAST}\n` });
    for (const fails of ["ci", "last"]) {
      const w = world({ fails });
      await expect(w.all.ready("out")).rejects.toThrow(Stop);
      expect(w.files).toEqual({});
    }
    const none = world({ last: null });
    await none.all.ready("out");
    expect(none.files).toEqual({ out: "last=\n" });
  });

  it("plan only looks, and says clear when nothing stops it", async () => {
    const { all, did, files } = world();
    await all.plan(LAST, "out", "sum");
    expect(did).toEqual([`key ${LAST}`, "look"]);
    expect(files.out).toBe("brake=clear\nreasons=[]\n");
    expect(files.sum).toMatch(/^Migraciones pendientes: m\. El freno no/);
  });

  it("plan says stop with any reason, each on GitHub's page", async () => {
    const reasons = ["f, línea 2: DELETE en t", "g: `x`"];
    const { all, files } = world({ plan: { pending: [], reasons } });
    await all.plan(LAST, "out", "sum");
    expect(files.out).toBe(`brake=stop\nreasons=${JSON.stringify(reasons)}\n`);
    expect(files.sum).toContain("espera su aprobación");
    expect(files.sum).toContain("\n- f, línea 2: DELETE en t\n- g: 'x'\n");
  });

  it.each(["", "main", "--output=x", undefined])(
    "takes %j as no commit",
    async (since) => {
      for (const go of ["plan", "apply"] as const) {
        const { all, did } = world();
        if (go === "plan") await all.plan(since as string, "out", "sum");
        else await all.apply(since as string, "[]");
        expect(did[0]).toBe("key null");
      }
    },
  );

  it("apply looks again, and runs with the same reasons or fewer", async () => {
    for (const allowed of [
      ["a", "b"],
      ["a", "b", "c"],
    ]) {
      const { all, did } = world({
        plan: { pending: [], reasons: ["a", "b"] },
      });
      await all.apply(LAST, JSON.stringify(allowed));
      expect(did).toEqual([`key ${LAST}`, "look", "run"]);
    }
  });

  it.each(["[]", '["a"]'])("apply runs nothing past %s", async (allowed) => {
    const { all, did } = world({ plan: { pending: [], reasons: ["a", "b"] } });
    await expect(all.apply(LAST, allowed)).rejects.toThrow(
      /not as it was.*Nothing was run.*\n.*b$/s,
    );
    expect(did).not.toContain("run");
  });

  it("apply without the plan's answer runs nothing", async () => {
    const { all, did } = world();
    await expect(all.apply(LAST, "")).rejects.toThrow();
    expect(did).not.toContain("run");
  });

  it("current and approved end at GitHub's no", () => {
    const { all, did } = world();
    all.current();
    all.approved("7", "owner");
    expect(did).toEqual([`last ${SHA}`, "approved 7 owner"]);
    expect(() => world({ fails: "last" }).all.current()).toThrow(Stop);
    expect(() => world({ fails: "approved" }).all.approved("7", "o")).toThrow(
      Stop,
    );
  });

  it("say a stop's words, and of any other error only its kind", () => {
    expect(lastWords("plan", new Stop("why"))).toBe("why");
    for (const e of [new TypeError(url), url, { message: url }]) {
      const said = lastWords("plan", e);
      expect(said).toMatch(
        /^plan: an unexpected (TypeError|error)\. Its message is not shown/,
      );
      for (const part of [SECRET, HOST, REF]) expect(said).not.toContain(part);
    }
  });
});

// The step as GitHub runs it, with a key of an invented project on a host that does not exist.
describe("the command", () => {
  const dir = mkdtempSync(join(tmpdir(), "mechaboard-job-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const run = (args: string[], env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, ["tools/deploy/job.mjs", ...args], {
      encoding: "utf8",
      env: { ...process.env, DIRECT_URL: undefined, ...env },
    });
    return { status: r.status, log: `${r.stdout}${r.stderr}` };
  };
  const KEY = { DIRECT_URL: url, HOSTED_PROJECT_REF: REF, GITHUB_REF: MAIN };
  const out = join(dir, "out");

  it("says what it takes", () => {
    expect(run([])).toEqual({
      status: 1,
      log: expect.stringMatching(
        /^Usage: .*ready \| plan \| approved \| current \| apply/,
      ),
    });
    expect(run(["toString"]).status).toBe(1);
  });

  it.each([
    ["plan", ["plan", "", out, out]],
    ["apply", ["apply", "", "[]"]],
  ])(
    "%s ends at a database it cannot reach, without its address",
    (_, args) => {
      const { status, log } = run(args, KEY);
      expect(status).toBe(1);
      expect(log).toMatch(
        /^The database did not answer what is pending \(E[A-Z_]+\)\. Nothing was run\.$/m,
      );
      for (const part of [SECRET, HOST, REF]) expect(log).not.toContain(part);
    },
  );

  it.each([
    ["plan", ["plan", "", out, out]],
    ["apply", ["apply", "", "[]"]],
  ])("%s runs nothing off main or without the key", (_, args) => {
    expect(run(args, { ...KEY, GITHUB_REF: "refs/pull/1/merge" }).log).toMatch(
      /on main\. Nothing was run/,
    );
    expect(run(args, { GITHUB_REF: MAIN }).log).toMatch(
      /lacks its secret DIRECT_URL/,
    );
  });

  it("approved and current end red without an answer from GitHub", () => {
    const none = {
      GH_TOKEN: "invented",
      GH_REPO: "invented/invented",
      GH_HOST: "github.invalid",
    };
    expect(run(["approved", "7", "owner"], none).status).toBe(1);
    expect(run(["current"], none).status).toBe(1);
  });
});

// Each step is a command of package.json: changed there, the brake would read a file the deploy doesn't run.
it("the deploy runs the files the brake reads", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
  const run = DEPLOY_STEPS.filter(([cmd]) => cmd === "pnpm").map(([, a]) => a);
  expect(run).toEqual([["db:lockdown"], ["db:bootstrap"]]);
  // pnpm runs these around a script, unseen.
  for (const [name] of run)
    for (const around of [`pre${name}`, `post${name}`])
      expect(scripts).not.toHaveProperty([around]);
  expect(scripts["db:lockdown"]).toBe(
    "prisma db execute --file prisma/sql/lockdown.sql",
  );
  expect(scripts["db:bootstrap"]).toBe(
    "prisma db execute --file prisma/sql/bootstrap.sql",
  );
});

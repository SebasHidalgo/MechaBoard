import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { touchesCode } from "../../tools/ci/changed.mjs";
import { shotSpecs } from "../../tools/ci/shots.mjs";
import { ciJobs, requiredChecks } from "../../tools/env/guide.mjs";

// CI fits the monthly minutes (docs/deploy.md §5.10).
const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const job = (name: string) => {
  const start = ci.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(-1);
  const next = ci.slice(start + 1).search(/\n {2}[a-z0-9-]+:\n/);
  return next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next);
};
const HEAVY = ["db", "build", "e2e", "auth-e2e-shard"];
// The two that run the build another job made.
const ON_BUILD = ["e2e", "auth-e2e-shard"];

describe("the CI workflow", () => {
  it("runs on pull requests, and on pushes to main only", () => {
    const on = ci.slice(ci.indexOf("\non:\n"), ci.indexOf("\nconcurrency:"));
    expect(on).toMatch(/\n {2}pull_request:\n/);
    expect(on).toMatch(/\n {2}push:\n {4}branches: \[main\]\n/);
  });

  // On main, every merge's run finishes: a later run compares only against its own push.
  it("cancels a pull request's run that a newer push replaces, never main's", () => {
    expect(ci).toMatch(
      /concurrency:\n {2}group: ci-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/,
    );
  });

  // Skipped only on an explicit "false": a missing answer runs everything.
  it("db runs after checks, and only when the change can affect it", () => {
    expect(job("db")).toMatch(
      /\n {4}needs: checks\n {4}if: needs\.checks\.outputs\.code != 'false'\n/,
    );
  });

  it.each(["checks", "build"])(
    "%s tells the jobs after it whether the change touches code",
    (name) => {
      expect(job(name)).toMatch(
        /outputs:\n {6}code: \$\{\{ steps\.changes\.outputs\.code \}\}/,
      );
      expect(job(name)).toContain(
        'run: node tools/ci/changed.mjs "$BASE" >> "$GITHUB_OUTPUT"',
      );
    },
  );

  // CI-RAPIDO: eleven jobs built the same app.
  describe("the one build", () => {
    it("is made once, with the trace check, beside checks", () => {
      expect(ci.match(/pnpm build\b/g)).toHaveLength(1);
      expect(job("build")).toMatch(/\n {8}run: pnpm build\n/);
      expect(job("build")).not.toMatch(/\n {4}needs:/);
      const { build } = JSON.parse(
        readFileSync("package.json", "utf8"),
      ).scripts;
      expect(build).toMatch(/&& node tools\/build\/check-traces\.mjs$/);
    });

    it("does nothing after a change to the docs alone", () => {
      const [, ...after] = job("build")
        .slice(job("build").indexOf("id: changes"))
        .split("\n      - ");
      expect(after.length).toBeGreaterThan(4);
      for (const step of after)
        expect(step).toContain("if: steps.changes.outputs.code != 'false'");
    });

    it("is stamped with its commit, and kept one day without Next's cache", () => {
      const text = job("build");
      expect(text).toContain(
        "run: node tools/ci/built.mjs stamp && tar --zstd -cf build.tar.zst --exclude=.next/cache .next\n",
      );
      expect(text).toMatch(
        /uses: actions\/upload-artifact@[0-9a-f]{40} # v[0-9.]+\n {8}with:\n {10}name: build\n {10}path: build\.tar\.zst\n {10}retention-days: 1\n/,
      );
    });

    it.each(ON_BUILD)("%s takes it, and refuses another commit's", (name) => {
      const text = job(name);
      expect(text).toMatch(/\n {4}needs: build\n/);
      expect(text).toMatch(
        /uses: actions\/download-artifact@[0-9a-f]{40} # v[0-9.]+\n {8}with:\n {10}name: build\n {6}- run: tar --zstd -xf build\.tar\.zst && node tools\/ci\/built\.mjs check\n/,
      );
    });

    it("serves the sign-in e2e once its values are the stack's", () => {
      const config = readFileSync("playwright.auth.config.ts", "utf8");
      expect(config).toMatch(
        /process\.env\.CI\s+\? "node tools\/ci\/built\.mjs check"\s+: "pnpm build"/,
      );
    });

    // GitHub counts a skipped job as passed: a required check that only waited for the build would let a broken one through.
    it("broken, cut by its time limit or cancelled, turns e2e red: the job runs all the same, and fails at its first step", () => {
      expect(job("e2e")).toMatch(
        /\n {4}if: \$\{\{ needs\.build\.outputs\.code != 'false' && \(!cancelled\(\) \|\| needs\.build\.result != 'success'\) \}\}\n/,
      );
      expect(job("e2e")).toMatch(
        /\n {4}steps:\n(?: {6}#.*\n)? {6}- run: test "\$\{\{ needs\.build\.result \}\}" = success\n/,
      );
    });
  });

  // A job cut off by its time limit still leaves the traces of the tests that failed before (F2-G3).
  it.each(["e2e", "auth-e2e-shard"])(
    "%s uploads its traces when it fails or is cancelled",
    (name) => {
      expect(job(name)).toMatch(
        /\n {6}- uses: actions\/upload-artifact@[0-9a-f]{40} # v[0-9.]+\n {8}if: failure\(\) \|\| cancelled\(\)\n/,
      );
    },
  );

  // F3-B: the pictures a review looks at, never a fork's, and soon gone.
  it("keeps the pictures of a change's own screens a few days, for this repository's pull requests", () => {
    const text = job("auth-e2e-shard");
    expect(text).toMatch(
      /- if: github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository\n(?: {8,}.*\n)+? {8}run: node tools\/ci\/shots\.mjs "\$BASE" >> "\$GITHUB_ENV"\n/,
    );
    expect(text).toMatch(
      /if: \$\{\{ !cancelled\(\) && env\.AUTH_SHOTS != '' \}\}\n {8}with:\n {10}name: pantallas-\$\{\{ matrix\.shard \}\}\n {10}path: pantallas\/\n {10}retention-days: 5\n/,
    );
  });
  it("takes them of the sign-in specs the change touches, and of no other file", () => {
    expect(
      shotSpecs([
        "tests/auth-e2e/board.spec.ts",
        "tests/support/board.ts",
        "tests/e2e/smoke.spec.ts",
        "src/app/page.tsx",
      ]),
    ).toEqual(["board.spec.ts"]);
    expect(shotSpecs(null)).toEqual([]);
  });

  it.each(["e2e", "auth-e2e-shard"])(
    "%s installs its browsers through the cached action",
    (name) => {
      expect(job(name)).toMatch(
        /\n {6}- uses: \.\/\.github\/actions\/browsers\n {8}with:\n {10}browsers: /,
      );
      expect(job(name)).not.toMatch(/playwright install/);
    },
  );

  // Both wait on the network: the stack starts while the browsers arrive, and its own exit is the step's, kept though bash stops at a failure (CI-RAPIDO).
  it("starts each part's stack beside its browsers, and waits for it before the tests", () => {
    const text = job("auth-e2e-shard");
    const at = (part: string) => {
      expect(text).toContain(part);
      return text.indexOf(part);
    };
    const order = [
      at(
        "run: (node tools/auth/local-stack.mjs && code=0 || code=$?; echo $code > ~/stack.exit) > ~/stack.log 2>&1 &\n",
      ),
      at("uses: ./.github/actions/browsers"),
      at("timeout 300 bash -c 'until [ -s ~/stack.exit ]; do sleep 1; done'"),
      at('exit "$(cat ~/stack.exit || echo 1)"'),
      at("playwright test"),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // apt restarts the services it touches: Docker's would take the stack with it.
    expect(readFileSync(".github/actions/browsers/action.yml", "utf8")).toMatch(
      /nrconf\{restart\} = 'l'.*\/etc\/needrestart\/conf\.d\//,
    );
  });

  // public.ecr.aws refuses the runners («Data limit exceeded»), and the CLI waited 12 s before the other one (CI-RAPIDO).
  it("takes the stack's images from the registry that answers the runners", () => {
    expect(job("auth-e2e-shard")).toMatch(
      /\n {4}env:\n(?: {6}#.*\n)? {6}SUPABASE_INTERNAL_IMAGE_REGISTRY: ghcr\.io\n/,
    );
  });

  // On #26 the browsers came from the cache, and WebKit's system packages took the job's 20 minutes.
  describe("the browsers' action", () => {
    const action = readFileSync(".github/actions/browsers/action.yml", "utf8");
    it("keeps the browsers and the system packages they need in one cache", () => {
      expect(action).toMatch(
        /~\/\.cache\/ms-playwright\n\s+~\/\.cache\/playwright-debs/,
      );
      expect(action).toMatch(
        /sudo cp ~\/\.cache\/playwright-debs\/\*\.deb \/var\/cache\/apt\/archives\//,
      );
    });
    // After #35 and #47 (F2-H2): a cache saved once grew stale, and every run downloaded 48 MB from a slow mirror.
    it("restores the newest cache and saves a new one whenever the install downloaded packages, right after installing", () => {
      expect(action).toMatch(
        /uses: actions\/cache\/restore@[0-9a-f]{40} # v\d+/,
      );
      expect(action).toMatch(/key: playwright-.+-\$\{\{ github\.run_id \}\}\n/);
      expect(action).toMatch(
        /if: steps\.install\.outputs\.fresh == 'true'\n\s+uses: actions\/cache\/save@[0-9a-f]{40} # v\d+/,
      );
    });
    // After #54's merge (F2-H2): main's first run on a name it had never saved found nothing, and a slow mirror cut it.
    describe("its cache's name", () => {
      const key = action.match(/\n\s+key: (playwright-.+)\n/)?.[1] ?? "";
      const fallbacks = (
        action.match(/restore-keys: \|\n((?: +playwright-.+\n)+)/)?.[1] ?? ""
      )
        .trim()
        .split(/\n\s*/);
      const named = (template: string, set: string, image = "20261129.15.1") =>
        template
          .replaceAll("${{ steps.pw.outputs.os }}", "ubuntu26")
          .replaceAll("${{ steps.pw.outputs.set }}", set)
          .replaceAll("${{ steps.pw.outputs.version }}", "1.65.1")
          .replaceAll("${{ steps.pw.outputs.image }}", image)
          .replaceAll("${{ github.run_id }}", "50114754448");
      const restores = (set: string, saved: string) =>
        fallbacks.findIndex((f) => saved.startsWith(named(f, set)));
      it("names the system, the browsers joined by «+», Playwright, the image and the run", () => {
        expect(action).toMatch(/os=\$ImageOS"/);
        expect(action).toMatch(/image=\$ImageVersion"/);
        expect(action).toMatch(/set=\$\(echo "\$BROWSERS" \| tr ' ' '\+'\)/);
        expect(named(key, "chromium+webkit")).toBe(
          "playwright-ubuntu26-chromium+webkit-1.65.1-20261129.15.1-50114754448",
        );
      });
      it("restores this image's cache first, then these browsers' from any image, then any cache at all", () => {
        const both = named(key, "chromium+webkit");
        const elsewhere = named(key, "chromium+webkit", "20261214.36.1");
        expect(fallbacks).toHaveLength(3);
        expect(restores("chromium+webkit", both)).toBe(0);
        expect(restores("chromium+webkit", elsewhere)).toBe(1);
        expect(restores("chromium", both)).toBe(2);
        expect(restores("chromium+webkit", named(key, "chromium"))).toBe(2);
        expect(
          restores(
            "chromium",
            "playwright-ubuntu26-20261129.15.1-1.65.1-chromium",
          ),
        ).toBe(2);
      });
    });
    it("saves a cache under its own name whenever it restored another's", () => {
      expect(action).toMatch(
        /EXACT: \$\{\{ steps\.cache\.outputs\.cache-primary-key \}\}\n\s+MATCHED: \$\{\{ steps\.cache\.outputs\.cache-matched-key \}\}\n/,
      );
      expect(action).toMatch(
        /if \[ -n "\$new" \] \|\| \[\[ "\$MATCHED" != "\$\{EXACT%-\*\}-"\* \]\]; then echo "fresh=true"/,
      );
    });
    it("keeps only this set's browsers and the packages installed now, so a cache carries nothing old", () => {
      expect(action).toMatch(
        /case " \$BROWSERS " in \*" webkit "\*\) ;; \*\) rm -rf ~\/\.cache\/ms-playwright\/webkit-\*;; esac/,
      );
      expect(action).toMatch(
        /dpkg-query -W -f='\$\{Package\}_\$\{Version\}\\n' \| sed 's\/:\/%3a\/g'/,
      );
      expect(action).toMatch(/rm -f ~\/\.cache\/playwright-debs\/\*\.deb\n/);
      expect(action).toMatch(
        /grep -qxF "\$\{name%_\*\}" <<< "\$installed"; then cp "\$deb" ~\/\.cache\/playwright-debs\/; fi/,
      );
      expect(action).toMatch(
        /new=\$\(comm -13 <\(echo "\$held" \| sort\) <\(ls ~\/\.cache\/playwright-debs \| sort\)\)/,
      );
    });
    it("stops a stalled install and tries once more, never waiting out the job", () => {
      expect(action).toMatch(
        /timeout (\d+) pnpm exec playwright install --with-deps \$BROWSERS \|\| \{[^}]*timeout \1 pnpm exec playwright install --with-deps \$BROWSERS; \}/,
      );
    });
    // The timeout ends pnpm, not the apt-get it started as root: the retry met dpkg's lock (#35, #47).
    it("stops the cut install's apt-get, and waits for dpkg, before the retry", () => {
      expect(action).toMatch(/sudo pkill -x apt-get/);
      expect(action).toMatch(/pgrep -x apt-get .*pgrep -x dpkg/);
      expect(action).toMatch(/sudo dpkg --configure -a/);
    });
  });

  // The sign-in e2e runs in parallel parts, each with its own stack (docs/deploy.md §5.10).
  it("cuts the sign-in e2e into parts by time, every part running to its end", () => {
    const shards = job("auth-e2e-shard");
    expect(shards).toMatch(
      /\n {4}strategy:\n {6}fail-fast: false\n {6}matrix:\n {8}shard: \[1, 2, 3, 4, 5, 6, 7, 8, 9, 10\]\n/,
    );
    expect(shards).toContain(
      "run: node tools/ci/parts.mjs ${{ matrix.shard }}/${{ strategy.job-total }} part.txt\n",
    );
    expect(shards).toContain(
      "run: pnpm exec playwright test -c playwright.auth.config.ts --test-list part.txt\n",
    );
    expect(shards).toMatch(/name: auth-e2e-traces-\$\{\{ matrix\.shard \}\}/);
  });

  // The required check keeps its name: it passes only when the build and every part did, or a docs-only change skipped them.
  it("gathers the parts in the auth-e2e check", () => {
    const gate = job("auth-e2e");
    expect(gate).toMatch(/\n {4}needs: \[build, auth-e2e-shard\]\n/);
    // Even in a cancelled run it reports, red: a required check left skipped would pass.
    expect(gate).toMatch(/\n {4}if: always\(\)\n/);
    expect(gate).toContain(
      '\n      - run: test "${{ needs.build.result }}" = success && { test "${{ needs.build.outputs.code }}" = false || test "${{ needs.auth-e2e-shard.result }}" = success; }\n',
    );
  });

  // A job's check is named by its id unless it says otherwise: a renamed required check never reports.
  it("names no job but the shards, whose own checks are not required", () => {
    const named = [
      ...ci.slice(ci.indexOf("\njobs:\n")).matchAll(/\n {2}([a-z0-9-]+):\n/g),
    ]
      .map((m) => m[1])
      .filter((name) => /\n {4}name: /.test(job(name)));
    expect(named).toEqual(["auth-e2e-shard"]);
  });

  // Required checks (docs/deploy.md §2.16) must be jobs that always report, or a PR waits forever; a shard reports under its own name, and e2e and auth-e2e answer for the build.
  it("names in docs/deploy.md exactly the jobs the workflow runs, as required checks", () => {
    const listed = requiredChecks(readFileSync("docs/deploy.md", "utf8"));
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.sort()).toEqual(ciJobs(ci).sort());
  });
});

// The repository is public: what this workflow grants its own runs, and what a fork's code could find on disk.
describe("the workflow in a public repository", () => {
  const FILES = [
    ".github/workflows/ci.yml",
    ".github/workflows/caches.yml",
    ".github/actions/browsers/action.yml",
  ];
  const scripts = (text: string) =>
    [...text.matchAll(/\n( *)(?:- )?run: (\|\n(?:\1 {2,}.*\n|\n)*|.*\n)/g)].map(
      (m) => m[2],
    );

  it("grants the token reading only, once for every job", () => {
    expect(ci).toMatch(/\npermissions:\n {2}contents: read\n/);
    expect(ci.match(/permissions:/g)).toHaveLength(1);
  });

  it.each(FILES)("%s pins every outside action to a commit", (file) => {
    const uses = [...readFileSync(file, "utf8").matchAll(/uses: (\S+)/g)]
      .map((m) => m[1])
      .filter((u) => !u.startsWith("./"));
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
  });

  it.each(FILES)("%s writes no event or input into a script", (file) => {
    const found = scripts(readFileSync(file, "utf8"));
    expect(found.length).toBeGreaterThan(0);
    for (const s of found)
      expect(s).not.toMatch(
        /\$\{\{[^}]*\b(github\.event|github\.head_ref|inputs\.)/,
      );
  });

  it.each(HEAVY)("%s keeps no token on disk", (name) => {
    expect(job(name)).toMatch(
      /- uses: actions\/checkout@\S+ # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n/,
    );
  });
});

describe("what a change touches", () => {
  it.each([
    [["README.md", "docs/deploy.md"], false],
    [["CLAUDE.md", "AGENTS.md", ".claude/settings.json"], false],
    [["docs/tenancy.md", "src/proxy.ts"], true],
    [[".env.example"], true],
    [[".github/workflows/ci.yml"], true],
    [["prisma/sql/bootstrap.sql"], true],
    [["tests/e2e/smoke.spec.ts"], true],
  ])("%j touches code: %s", (files, code) => {
    expect(touchesCode(files)).toBe(code);
  });
});

// The command CI runs, in a repo of its own with no remote: nothing reaches the network.
describe("the command CI runs", () => {
  const repo = mkdtempSync(join(tmpdir(), "mechaboard-ci-"));
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const script = resolve("tools/ci/changed.mjs");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [script, ...args], {
      cwd: repo,
      encoding: "utf8",
    }).trim();
  const commit = (message: string) => {
    git("add", "-A");
    git(
      "-c",
      "user.name=ci",
      "-c",
      "user.email=ci@example.com",
      "commit",
      "-qm",
      message,
    );
    return git("rev-parse", "HEAD");
  };
  let base = "";
  beforeAll(() => {
    git("init", "-q");
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "notes.ts"), "export {};\n");
    base = commit("code");
  });

  it("compares against the base it is given", () => {
    expect(run(base)).toBe("code=false");
    writeFileSync(join(repo, "README.md"), "# docs\n");
    commit("docs");
    expect(run(base)).toBe("code=false");
  });

  it("counts a file moved out of the code as code", () => {
    const before = git("rev-parse", "HEAD");
    mkdirSync(join(repo, "docs"), { recursive: true });
    git("mv", "src/notes.ts", join("docs", "notes.md"));
    commit("move");
    expect(run(before)).toBe("code=true");
  });

  it("runs everything when the base is missing or unknown", () => {
    expect(run()).toBe("code=true");
    expect(run("0".repeat(40))).toBe("code=true");
    expect(run("f".repeat(40))).toBe("code=true");
  });
});

import { describe, expect, it } from "vitest";
import {
  authProblems,
  bootstrapRoles,
  ciJobs,
  ciProblems,
  commandProblems,
  docRefs,
  headings,
  leaves,
  parseJsonc,
  pathProblems,
  pointerProblems,
  pointersIn,
  requiredChecks,
  roleProblems,
  sectionProblems,
  selfPointerProblems,
  sectionText,
  syncedFields,
  unreadConfig,
  variableProblems,
  variableRows,
  vercelProblems,
  vercelStepRows,
  versionProblems,
} from "../../tools/env/guide.mjs";
import { repoProblems } from "../../tools/env/repo.mjs";

// Each check of docs/deploy.md fails on a gap it was written to catch, and passes on a complete guide.
const HEADER =
  "| Variable | Para qué sirve | Cómo conseguirla | Production | Preview | Local y otros | ¿Secreta? | Al cambiarla |\n| --- | --- | --- | --- | --- | --- | --- | --- |";
const row = (name: string, production: string, preview = "Opcional") =>
  `| \`${name}\` | x | x | ${production} | ${preview} | x | No | x |`;
const step = (name: string, envs: string) =>
  `| \`${name}\` | ${envs} | Config | x |`;
const guideWith = (steps: string[], ...rows: string[]) =>
  [
    "# Guía",
    "## 1. Antes de empezar",
    "## 2. El camino",
    "### 2.9 Auth",
    "### 2.12 Vercel",
    "| Variable | Entornos | Tipo | De dónde sale |",
    "| --- | --- | --- | --- |",
    ...steps,
    "## 3. Variables",
    HEADER,
    ...rows,
    "## 4. Final",
    "## 5. Procedimientos",
    "### 5.1 Un cambio",
  ].join("\n");
const guide = (...rows: string[]) => guideWith([], ...rows);

describe("the guide's structure", () => {
  it("reads numbered headings and the text of one section", () => {
    const g = guide(row("A_B", "Obligatoria"));
    expect(headings(g).map((h) => h.id)).toEqual([
      "1",
      "2",
      "2.9",
      "2.12",
      "3",
      "4",
      "5",
      "5.1",
    ]);
    expect(sectionText(g, "3")).toContain("`A_B`");
    expect(sectionText(g, "3")).not.toContain("## 4.");
    expect(sectionText(g, "2")).toContain("### 2.9");
    expect(sectionText(g, "9")).toBe("");
  });

  it("reads each variable with its Production and Preview columns", () => {
    expect(variableRows(guide(row("A_B", "Obligatoria", "Nunca")))).toEqual([
      { name: "A_B", production: "Obligatoria", preview: "Nunca" },
    ]);
  });

  it("reads a table whose cells were padded by the formatter", () => {
    const padded = "|  `A_B`        | x | x | Opcional | Nunca | x | No | x |";
    expect(variableRows(guide(padded))).toEqual([
      { name: "A_B", production: "Opcional", preview: "Nunca" },
    ]);
    expect(
      vercelStepRows(
        guideWith(["|  `A_B`      | Solo Production |  Config | x |"]),
      ),
    ).toEqual([{ name: "A_B", envs: "Solo Production" }]);
  });

  it("asks for the five parts, in order", () => {
    expect(sectionProblems(guide())).toEqual([]);
    expect(
      sectionProblems("## 1. a\n## 2. b\n## 5. e\n## 3. c\n## 4. d\n"),
    ).toEqual([
      "  docs/deploy.md: its parts must be §1, §2, §3, §4 and §5, in that order",
    ]);
    expect(sectionProblems("## 1. Uno\n## 2. Dos\n")).toEqual([
      "  §3: a section docs/deploy.md must have, missing",
      "  §4: a section docs/deploy.md must have, missing",
      "  §5: a section docs/deploy.md must have, missing",
    ]);
  });
});

describe("every variable", () => {
  const base = {
    app: ["APP_URL", "DEV_FLAG", "BOTH", "SALT", "VERCEL_ENV"],
    scripts: ["BOTH", "TOKEN", "VERCEL_ENV"],
    tests: ["PORT_X", "VERCEL_ENV"],
    platform: ["VERCEL_ENV"],
    localOnly: ["DEV_FLAG"],
    productionOnly: ["APP_URL"],
    vercelOnly: ["SALT"],
    read: [
      "APP_URL",
      "DEV_FLAG",
      "BOTH",
      "SALT",
      "TOKEN",
      "PORT_X",
      "VERCEL_ENV",
    ],
    example: ["APP_URL", "DEV_FLAG", "BOTH", "SALT", "TOKEN", "PORT_X"],
  };
  const rows = [
    row("APP_URL", "Obligatoria", "Nunca"),
    row("DEV_FLAG", "Nunca", "Nunca"),
    row("BOTH", "Opcional"),
    row("SALT", "Obligatoria", "Obligatoria"),
    row("TOKEN", "Nunca", "Nunca"),
    row("PORT_X", "Nunca", "Nunca"),
    row("VERCEL_ENV", "La pone Vercel", "La pone Vercel"),
  ];
  const steps = [
    step("APP_URL", "Solo Production"),
    step("BOTH", "Production y Preview"),
    step("SALT", "Production y Preview"),
  ];
  const complete = guideWith(steps, ...rows);

  it("passes when each one is documented as it is used", () => {
    expect(variableProblems({ ...base, guide: complete })).toEqual([]);
  });

  it("names a variable the code reads and the guide lacks", () => {
    const missing = complete.replace(`${row("BOTH", "Opcional")}\n`, "");
    expect(variableProblems({ ...base, guide: missing })).toContain(
      "  BOTH: read by code, missing from docs/deploy.md §3",
    );
  });

  it("names a row nothing reads", () => {
    const extra = guide(...rows, row("OLD_ONE", "Nunca"));
    expect(variableProblems({ ...base, guide: extra })).toContain(
      "  OLD_ONE: in docs/deploy.md §3, read by nothing",
    );
  });

  it("names a variable missing from .env.example or from the schemas", () => {
    expect(
      variableProblems({ ...base, guide: complete, example: ["APP_URL"] }),
    ).toContain("  SALT: read by code, missing from .env.example");
    expect(
      variableProblems({
        ...base,
        guide: complete,
        read: [...base.read, "NEW_ONE"],
      }),
    ).toContain("  NEW_ONE: read by code, missing from src/lib/env.mjs");
  });

  it("wants production's variables Obligatoria on Production", () => {
    const wrong = complete.replace(
      row("APP_URL", "Obligatoria", "Nunca"),
      row("APP_URL", "Opcional", "Nunca"),
    );
    expect(variableProblems({ ...base, guide: wrong })).toEqual([
      "  APP_URL: production's build needs it: \"Obligatoria\" in docs/deploy.md §3's Production column",
    ]);
  });

  it("wants a Vercel-only variable Obligatoria on Preview too", () => {
    const wrong = complete.replace(
      row("SALT", "Obligatoria", "Obligatoria"),
      row("SALT", "Obligatoria", "Opcional"),
    );
    expect(variableProblems({ ...base, guide: wrong })).toEqual([
      '  SALT: any Vercel build needs it: "Obligatoria" in docs/deploy.md §3\'s Production and Preview columns',
    ]);
  });

  it("wants a local, script or test variable Nunca on Vercel", () => {
    const wrong = complete.replace(
      row("TOKEN", "Nunca", "Nunca"),
      row("TOKEN", "Opcional", "Nunca"),
    );
    expect(variableProblems({ ...base, guide: wrong })).toContain(
      '  TOKEN: never on Vercel (a script, test or local variable), and its Production column in docs/deploy.md §3 is not "Nunca"',
    );
  });

  it("wants an app variable on Vercel to say how, and a Vercel row to be one the app reads", () => {
    const wrong = complete.replace(
      row("BOTH", "Opcional"),
      row("BOTH", "Nunca"),
    );
    expect(variableProblems({ ...base, guide: wrong })).toContain(
      '  BOTH: read by the app, and its Production column in docs/deploy.md §3 is not "Obligatoria" or "Opcional"',
    );
    const stray = complete.replace(
      row("DEV_FLAG", "Nunca", "Nunca"),
      row("DEV_FLAG", "Opcional", "Nunca"),
    );
    expect(variableProblems({ ...base, guide: stray })).toContain(
      "  DEV_FLAG: set on Vercel according to docs/deploy.md §3, but not a variable the deployed app reads",
    );
  });
});

describe("what the schema requires everywhere", () => {
  const base = {
    app: ["NEEDED", "OTHER"],
    scripts: [],
    tests: [],
    platform: [],
    localOnly: [],
    productionOnly: [],
    vercelOnly: [],
    required: ["NEEDED"],
    read: ["NEEDED", "OTHER"],
    example: ["NEEDED", "OTHER"],
  };
  const steps = [
    step("NEEDED", "Production y Preview"),
    step("OTHER", "Production y Preview"),
  ];

  it("must be Obligatoria on Production and on Preview", () => {
    const ok = guideWith(
      steps,
      row("NEEDED", "Obligatoria", "Obligatoria"),
      row("OTHER", "Opcional"),
    );
    expect(variableProblems({ ...base, guide: ok })).toEqual([]);
    const wrong = guideWith(
      steps,
      row("NEEDED", "Obligatoria", "Opcional"),
      row("OTHER", "Opcional"),
    );
    expect(variableProblems({ ...base, guide: wrong })).toEqual([
      '  NEEDED: any Vercel build needs it: "Obligatoria" in docs/deploy.md §3\'s Production and Preview columns',
    ]);
  });

  it("takes a word that only starts like Obligatoria for something else", () => {
    const wrong = guideWith(
      steps,
      row("NEEDED", "Obligatoriamente no", "Obligatoria"),
      row("OTHER", "Opcional"),
    );
    expect(variableProblems({ ...base, guide: wrong }).length).toBeGreaterThan(
      0,
    );
  });
});

describe("the table of adding variables on Vercel (2.12)", () => {
  const base = {
    app: ["APP_URL", "SALT"],
    scripts: [],
    tests: [],
    platform: [],
    localOnly: [],
    productionOnly: ["APP_URL"],
    vercelOnly: ["SALT"],
    read: ["APP_URL", "SALT"],
    example: ["APP_URL", "SALT"],
  };
  const rows = [
    row("APP_URL", "Obligatoria", "Nunca"),
    row("SALT", "Obligatoria", "Obligatoria"),
  ];
  const steps = [
    step("APP_URL", "Solo Production"),
    step("SALT", "Production y Preview"),
  ];

  it("passes when it lists what section 3 sets on Vercel, in the same environments", () => {
    expect(
      variableProblems({ ...base, guide: guideWith(steps, ...rows) }),
    ).toEqual([]);
  });

  it("names a variable section 3 sets on Vercel that the table lacks", () => {
    expect(
      variableProblems({ ...base, guide: guideWith(steps.slice(1), ...rows) }),
    ).toEqual([
      "  APP_URL: set on Vercel according to docs/deploy.md §3, missing from the table of §2.12",
    ]);
  });

  it("names a row of the table that section 3 does not set on Vercel", () => {
    const extra = [...steps, step("OLD_ONE", "Solo Production")];
    expect(
      variableProblems({ ...base, guide: guideWith(extra, ...rows) }),
    ).toEqual([
      "  OLD_ONE: in the table of docs/deploy.md §2.12, but §3 does not set it on Vercel",
    ]);
  });

  it("names a row whose environments differ from the Production and Preview columns", () => {
    const wrong = [step("APP_URL", "Production y Preview"), steps[1]];
    expect(
      variableProblems({ ...base, guide: guideWith(wrong, ...rows) }),
    ).toEqual([
      "  APP_URL: its environments in the table of docs/deploy.md §2.12 differ from the Production and Preview columns of §3",
    ]);
  });
});

describe("Vercel's configuration", () => {
  const vercel = {
    regions: ["pdx1"],
    crons: [{ path: "/cron/retencion", schedule: "0 9 * * *" }],
  };

  const where = (region: string, cron: string) =>
    `### 2.12 Vercel\n${region}\n### 2.14 Tarea\n${cron}\n## 3. Variables\n`;

  it("passes when the cron's path and schedule are in 2.14 and the region in 2.12", () => {
    expect(
      vercelProblems({
        guide: where("pdx1", "`/cron/retencion` `0 9 * * *`"),
        vercel,
      }),
    ).toEqual([]);
  });

  it("names a cron, a schedule or a region the guide lacks", () => {
    expect(vercelProblems({ guide: "nada", vercel })).toEqual([
      "  /cron/retencion: a cron in vercel.json, missing from docs/deploy.md §2.14",
      "  0 9 * * *: the schedule of /cron/retencion in vercel.json, missing from docs/deploy.md §2.14",
      "  pdx1: a function region in vercel.json, missing from docs/deploy.md §2.12",
    ]);
  });

  it("does not take a mention in another section for the one that matters", () => {
    expect(
      vercelProblems({
        guide: where("nada", "nada") + "pdx1 `/cron/retencion` `0 9 * * *`",
        vercel,
      }),
    ).toHaveLength(3);
  });
});

describe("the required checks", () => {
  const yaml = [
    "name: CI",
    "jobs:",
    "  checks:",
    "    runs-on: x",
    "  db:",
    "    runs-on: x",
    "  build:",
    "    runs-on: x",
    "  auth-e2e-shard:",
    "    strategy:",
    "      matrix: {}",
    "    name: auth-e2e shard 1",
    "  auth-e2e:",
    "    needs: [checks]",
    "",
  ].join("\n");

  it("are the jobs that report under their own name, save the build, which e2e and auth-e2e answer for", () => {
    expect(ciJobs(yaml)).toEqual(["checks", "db", "auth-e2e"]);
  });

  it("read from «Checks requeridos»", () => {
    expect(
      requiredChecks("Checks requeridos: `checks`, `db` y `auth-e2e`.\n"),
    ).toEqual(["checks", "db", "auth-e2e"]);
  });

  it("pass when the ruleset names exactly those jobs, and name each gap", () => {
    const listed = "Checks requeridos: `checks`, `db`, `auth-e2e`.";
    expect(ciProblems({ guide: listed, ci: yaml })).toEqual([]);
    expect(
      ciProblems({ guide: "Checks requeridos: `checks`, `db`.", ci: yaml }),
    ).toEqual([
      '  auth-e2e: a CI job, missing from the ruleset\'s "Checks requeridos"',
    ]);
    expect(
      ciProblems({
        guide: "Checks requeridos: `checks`, `db`, `auth-e2e`, `lint`.",
        ci: yaml,
      }),
    ).toEqual([
      "  lint: a required check in docs/deploy.md that no CI job reports",
    ]);
  });
});

describe("Auth settings", () => {
  it("parses JSON with comments and trailing commas, keeping // inside strings", () => {
    expect(
      parseJsonc('{\n // c\n "a": "http://x", /* b */ "b": [1, 2,],\n}'),
    ).toEqual({ a: "http://x", b: [1, 2] });
  });

  it("lists the leaves, an array being one", () => {
    expect(leaves({ a: { b: 1, c: [1, 2] }, d: "x" })).toEqual([
      "a.b",
      "a.c",
      "d",
    ]);
  });

  it("reads the fields the sync writes, secrets included", () => {
    const source =
      "const desired = {\n  site_url: cfg.site_url,\n  mailer_otp_length: 6,\n};\nconst secrets = {\n  smtp_pass: env.X,\n};\n";
    expect(syncedFields(source)).toEqual([
      "site_url",
      "mailer_otp_length",
      "smtp_pass",
    ]);
  });

  it("finds a config.json leaf the sync never reads", () => {
    const source = "cfg.email.otp_length cfg.templates[name].file cfg.mfa.totp";
    expect(
      unreadConfig(
        [
          "$comment",
          "email.otp_length",
          "templates.magic_link.file",
          "mfa.totp",
          "email.new_one",
        ],
        source,
      ),
    ).toEqual(["email.new_one"]);
  });

  const at29 = (rows: string) => `### 2.9 Auth\n${rows}\n## 3. Variables\n`;
  const manual = at29(
    [
      "| `auth.jwt_expiry` | 3600 | Auth → Sessions |",
      "| `auth.sms` | off | nothing |",
    ].join("\n"),
  );
  const input = {
    guide: manual,
    local: ["auth.site_url", "auth.jwt_expiry", "auth.sms.twilio.enabled"],
    settings: {
      "auth.site_url": "site_url",
      "auth.jwt_expiry": null,
      "auth.sms.twilio.enabled": null,
    } as Record<string, string | null>,
    synced: ["site_url"],
    configUnread: [],
  };

  it("passes when each setting the sync does not write has a row by its path or a parent's", () => {
    expect(authProblems(input)).toEqual([]);
  });

  it("names a setting with no row", () => {
    expect(
      authProblems({ ...input, guide: at29("| `auth.sms` | x |") }),
    ).toEqual([
      "  auth.jwt_expiry: an Auth setting auth:sync does not write, missing from the manual table of docs/deploy.md §2.9 (a row naming it or a parent path)",
    ]);
  });

  it("names a setting nobody decided on, a stale entry and a field the sync lacks", () => {
    expect(
      authProblems({ ...input, local: [...input.local, "auth.brand_new"] }),
    ).toEqual([
      "  auth.brand_new: set in supabase/config.jsonc, unknown to tools/auth/settings.mjs: say which hosted field auth:sync writes for it, or null",
    ]);
    expect(authProblems({ ...input, local: input.local.slice(1) })).toContain(
      "  auth.site_url: in tools/auth/settings.mjs, not in supabase/config.jsonc",
    );
    expect(authProblems({ ...input, synced: [] })).toEqual([
      "  auth.site_url: tools/auth/settings.mjs says auth:sync writes site_url, and it does not",
    ]);
  });

  it("reads the manual rows only from 2.9, not from a table elsewhere", () => {
    const elsewhere = `${at29("| `auth.sms` | x |")}### 1.2 Otra\n| \`auth.jwt_expiry\` | 3600 |\n`;
    expect(authProblems({ ...input, guide: elsewhere })).toHaveLength(1);
  });

  it("wants a config.json leaf the sync never reads in the manual table too", () => {
    expect(authProblems({ ...input, configUnread: ["email.new_one"] })).toEqual(
      [
        "  supabase/auth/config.json: email.new_one: an Auth setting auth:sync does not write, missing from the manual table of docs/deploy.md §2.9 (a row naming it or a parent path)",
      ],
    );
  });
});

describe("the database's roles", () => {
  const sql =
    "FOREACH r IN ARRAY ARRAY['app_user', 'app_self'] LOOP\n  CREATE ROLE mechaboard_runtime LOGIN NOINHERIT;";

  it("are read from the bootstrap and each is named in the guide", () => {
    expect(bootstrapRoles(sql)).toEqual([
      "app_user",
      "app_self",
      "mechaboard_runtime",
    ]);
    expect(
      roleProblems({
        guide: "### 2.4 Base\n`app_user` `app_self`\n## 3. x\n",
        roles: bootstrapRoles(sql),
      }),
    ).toEqual([
      "  mechaboard_runtime: a role the bootstrap creates, missing from docs/deploy.md §2.4",
    ]);
  });

  it("counts a role named elsewhere in the guide as missing from 2.4", () => {
    expect(
      roleProblems({
        guide: "### 2.4 Base\n`app_user`\n### 2.5 Rol\n`app_self`\n",
        roles: ["app_user", "app_self"],
      }),
    ).toEqual([
      "  app_self: a role the bootstrap creates, missing from docs/deploy.md §2.4",
    ]);
  });

  it("reads a role created by a plain CREATE ROLE too", () => {
    expect(
      bootstrapRoles("CREATE ROLE app_x NOLOGIN;\nCREATE ROLE app_y LOGIN;"),
    ).toEqual(["app_x", "app_y"]);
  });
});

describe("what the guide tells you to type and cite", () => {
  it("only names pnpm scripts that exist", () => {
    const guide =
      "Corra `pnpm db:deploy`, `pnpm install` y `pnpm run antiguo`.\n```sh\npnpm exec prisma generate\npnpm local:start\n```";
    expect(
      commandProblems({ guide, scripts: ["db:deploy", "local:start"] }),
    ).toEqual([
      "  pnpm antiguo: named in docs/deploy.md, no such script in package.json",
    ]);
  });

  it("reads a command only where it is in code font, not in prose that says pnpm", () => {
    const prose =
      "Con pnpm una vez basta; pnpm sigue igual. Corra `pnpm local:start`.";
    expect(commandProblems({ guide: prose, scripts: ["local:start"] })).toEqual(
      [],
    );
  });

  it("only cites paths that exist, and skips routes, URLs, placeholders and globs", () => {
    const guide =
      "`src/lib/env.mjs`, `docs/viejo.md`, `/cron/retencion`, `https://a.b/c.ts`, `<project-ref>/x.json`, `tests/**/*.ts`, `tools/auth/`.\n```\nfalso/en/un/bloque.ts\n```";
    expect(
      pathProblems({ guide, exists: (p) => p !== "docs/viejo.md" }),
    ).toEqual([
      "  docs/viejo.md: a path docs/deploy.md cites, not in the repo",
    ]);
  });

  it("cites a root file by its name, and a typo in one is found", () => {
    expect(
      pathProblems({
        guide: "`vercel.json`, `vercell.json`, `.env.hosted`, `CLAUDE.md`",
        exists: (p) => p !== "vercell.json",
      }),
    ).toEqual(["  vercell.json: a path docs/deploy.md cites, not in the repo"]);
  });

  it("only points from the repo at headings that exist", () => {
    const g = guide();
    expect(
      pointersIn(
        'see docs/deploy.md §2.9, and docs/deploy.md, "Un cambio", and `docs/deploy.md` §5',
      ),
    ).toEqual(["§2.9", '"Un cambio"', "§5"]);
    expect(
      pointersIn(
        'readFileSync("docs/deploy.md", "utf8"), "docs/deploy.md"), "x"',
      ),
    ).toEqual([]);
    expect(
      pointersIn(
        "(docs/deploy.md §2.4, §2.5), docs/deploy.md§3, docs/deploy.md §2.10 and §2.11, and docs/deploy.md, «Un cambio»",
      ),
    ).toEqual(["§2.4", "§2.5", "§3", "§2.10", "§2.11", "«Un cambio»"]);
    expect(
      pointerProblems({
        guide: g,
        references: [
          { file: "e.ts", ref: "«Un cambio»" },
          { file: "f.ts", ref: "«Borrado»" },
        ],
      }),
    ).toEqual([
      "  f.ts: points at docs/deploy.md «Borrado», which is not a heading there",
    ]);
    expect(
      pointerProblems({
        guide: g,
        references: [
          { file: "a.ts", ref: "§2.9" },
          { file: "b.ts", ref: '"Un cambio"' },
          { file: "c.ts", ref: "§13" },
          { file: "d.ts", ref: '"Borrado"' },
        ],
      }),
    ).toEqual([
      "  c.ts: points at docs/deploy.md §13, which is not a heading there",
      '  d.ts: points at docs/deploy.md "Borrado", which is not a heading there',
    ]);
  });

  it("reads the docs files a text names, so one that was deleted is found", () => {
    expect(
      docRefs("see docs/tenancy.md, docs/viejo.md and docs/tenancy.md"),
    ).toEqual(["tenancy", "viejo"]);
  });

  it("keeps the tool versions the code pins", () => {
    expect(
      versionProblems({
        guide: "### 1.3 Herramientas\nNode 24, pnpm 10.33.0\n",
        versions: { node: "Node 24", pnpm: "pnpm 10.33.0", supabase: "3.4.0" },
      }),
    ).toEqual([
      "  supabase: the code pins 3.4.0, which docs/deploy.md §1.3 does not say",
    ]);
  });

  it("reads the versions from 1.3, not from a mention elsewhere", () => {
    const g = "### 1.3 Herramientas\nNode 22\n### 2.1 Repo\nNode 24\n";
    expect(
      versionProblems({ guide: g, versions: { node: "Node 24" } }),
    ).toHaveLength(1);
  });
});

describe("the guide's pointers to itself", () => {
  const g = [
    "## 2. Camino",
    "### 2.7 Resend",
    "1. a",
    "2. b",
    "### 2.9 Auth",
    "## 3. Variables",
    "Cómo generar un secreto",
  ].join("\n");

  it("passes when every section, step and title cited exists", () => {
    const ok = `${g}\nVea (2.9), en 2.7, 2.7 paso 2, 2.7, pasos 1 y 2 y (3, «Cómo generar un secreto»). Node (3.4.0).`;
    expect(selfPointerProblems(ok)).toEqual([]);
  });

  it("names a section, a step or a title that does not exist", () => {
    const bad = `${g}\nVea (2.19), en 5.99, 2.7 paso 3, y (3, «Un título que no existe»).`;
    expect(selfPointerProblems(bad)).toEqual([
      "  2.19: a section cited inside docs/deploy.md, not a heading there",
      "  5.99: a section cited inside docs/deploy.md, not a heading there",
      "  2.7, paso 3: a step cited inside docs/deploy.md, but that section has 2",
      "  3, «Un título que no existe»: a title cited inside docs/deploy.md, not in that section",
    ]);
  });
});

describe("a Supabase config left open", () => {
  it("fails on a string or a comment never closed, instead of hanging", () => {
    expect(() => parseJsonc('{"a": "abierta')).toThrow("never closed");
    expect(() => parseJsonc('{"a": 1 /* abierto')).toThrow("never closed");
  });
});

describe("the repo's own guide", () => {
  it("passes every check (pnpm env:check)", () => {
    const { problems, variables } = repoProblems();
    expect(problems).toEqual([]);
    expect(variables).toBeGreaterThan(0);
  });
});

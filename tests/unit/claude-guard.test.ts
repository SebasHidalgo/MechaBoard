import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

// Claude Code never reaches the hosted project: .claude/settings.json denies the hosted commands
// and .env.hosted, and its PreToolUse hook blocks any shell command that names them, however
// spelled (a deny rule only matches how a command starts).
const hook = (command: string, tool = "Bash") =>
  spawnSync("node", ["tools/claude/deny-hosted.mjs"], {
    input: JSON.stringify({ tool_name: tool, tool_input: { command } }),
    encoding: "utf8",
  });

describe("the hosted-project hook", () => {
  it.each([
    "pnpm db:deploy:hosted",
    "pnpm run db:deploy:hosted",
    "cd x && pnpm db:deploy:hosted",
    "pnpm auth:sync --apply",
    "pnpm run auth:sync",
    "node tools/hosted/deploy.mjs",
    "pnpm exec node ./tools/hosted/deploy.mjs",
    "node tools/auth/sync.mjs",
    "cat .env.hosted",
    "type .env.hosted",
    "python -c \"print(open('.env.hosted').read())\"",
    "cp .env.hosted /tmp/x",
  ])("blocks: %s", (command) => {
    const r = hook(command);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/hosted project/);
  });

  it("blocks it from PowerShell too", () => {
    expect(hook("Get-Content .env.hosted", "PowerShell").status).toBe(2);
  });

  it.each([
    "pnpm test",
    "pnpm db:test",
    "pnpm exec vitest run tests/unit/hosted.test.ts",
    "git log --oneline -3",
    "cat tools/hosted/hosted.mjs",
  ])("lets through: %s", (command) => {
    expect(hook(command).status).toBe(0);
  });
});

describe(".claude/settings.json", () => {
  const settings = JSON.parse(readFileSync(".claude/settings.json", "utf8"));
  const deny: string[] = settings.permissions?.deny ?? [];

  it.each([
    "Read(./.env.hosted)",
    "Edit(./.env.hosted)",
    "Bash(pnpm db:deploy:hosted *)",
    "Bash(pnpm auth:sync *)",
    "PowerShell(pnpm db:deploy:hosted *)",
    "PowerShell(pnpm auth:sync *)",
    "Edit(./.claude/settings.json)",
    "Edit(./tools/claude/**)",
  ])("denies %s", (rule) => {
    expect(deny).toContain(rule);
  });

  const HOOK = {
    type: "command",
    command: "node",
    args: ["${CLAUDE_PROJECT_DIR}/tools/claude/deny-hosted.mjs"],
    onFailure: "block",
  };

  it("runs the hook before every shell command, and blocks if the hook itself fails", () => {
    expect(settings.hooks.PreToolUse).toContainEqual({
      matcher: "Bash|PowerShell",
      hooks: [HOOK],
    });
  });

  // A hook runs in the shell's current folder: a relative path blocked every command after a cd elsewhere.
  it("the hook, as configured, runs from any folder", () => {
    const args = HOOK.args.map((a) =>
      a.replace("${CLAUDE_PROJECT_DIR}", process.cwd()),
    );
    const from = (command: string) =>
      spawnSync(HOOK.command, args, {
        cwd: tmpdir(),
        input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
        encoding: "utf8",
      }).status;
    expect(from("git status")).toBe(0);
    expect(from("pnpm db:deploy:hosted")).toBe(2);
  });
});

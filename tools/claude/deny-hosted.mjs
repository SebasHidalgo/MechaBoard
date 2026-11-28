// Claude Code's PreToolUse hook for Bash and PowerShell (.claude/settings.json): no command that
// reaches the hosted project or names .env.hosted runs, however it is spelled. Exit 2 blocks it.
import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const command = String(input.tool_input?.command ?? "");

const HOSTED = [
  /\.env\.hosted/i,
  /\b(db:deploy:hosted|auth:sync)\b/i,
  /\bnode\b[^\n;&|]*?tools[\\/]+(hosted[\\/]|auth[\\/]+sync\.mjs)/i,
];
if (HOSTED.some((r) => r.test(command))) {
  console.error(
    "Blocked: this reaches the hosted project or names .env.hosted. Only Guillermo runs pnpm db:deploy:hosted and pnpm auth:sync (docs/deploy.md).",
  );
  process.exit(2);
}

// Runs build.py headless with BLENDER_BIN from .env.local: pnpm brake:build [-- --stages render --quick]
import { execFileSync } from "node:child_process";

const bin = process.env.BLENDER_BIN;
if (!bin) throw new Error("BLENDER_BIN is not set (add it to .env.local)");
const args = process.argv.slice(2).filter((a) => a !== "--");
execFileSync(
  bin,
  [
    "-b",
    "--factory-startup",
    "--python-exit-code",
    "1",
    "-P",
    "tools/blender/brake/build.py",
    "--",
    ...args,
  ],
  { stdio: "inherit" },
);

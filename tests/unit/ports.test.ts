import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The local stack's and the test database's ports stay below Windows' dynamic range
// (49152–65535): after a Docker restart, WinNAT reserves blocks of it and the stack can no
// longer bind there (netsh interface ipv4 show excludedportrange protocol=tcp).
const ROOT = join(__dirname, "../..");
const DYNAMIC = 49152;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

// Every local port a file names: `"port": N`, `…_port: N` and 127.0.0.1:N / localhost:N.
function ports(text: string) {
  return [
    ...[...text.matchAll(/"(?:\w+_)?port"\s*:\s*(\d+)/g)].map((m) => +m[1]),
    ...[...text.matchAll(/(?:127\.0\.0\.1|localhost):(\d{4,5})/g)].map(
      (m) => +m[1],
    ),
  ];
}

describe("local ports", () => {
  const files = [
    "supabase/config.jsonc",
    "tools/db/test-db.mjs",
    "tools/auth/stack-env.mjs",
    "vitest.db.config.mts",
    ".env.example",
    ".github/workflows/ci.yml",
    "README.md",
    "tools/e2e/visual-baseline.sh",
  ];

  it("finds the stack's ports", () => {
    expect(ports(read("supabase/config.jsonc")).length).toBeGreaterThan(5);
  });

  it.each(files)("%s names no port in Windows' dynamic range", (file) => {
    // The app's own dev servers (3000, 3100, 3200) are far below; CI's service is 5432.
    expect(ports(read(file)).filter((p) => p >= DYNAMIC)).toEqual([]);
  });
});

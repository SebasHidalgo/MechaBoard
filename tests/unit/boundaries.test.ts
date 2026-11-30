import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The code's boundaries are lint rules (eslint.config.mjs); each one must catch its violation.
// Loaded by Node, not by Vite, on first use.
let eslint: import("eslint").ESLint | undefined;
async function problems(filePath: string, code: string) {
  const { ESLint } = createRequire(import.meta.url)(
    "eslint",
  ) as typeof import("eslint");
  eslint ??= new ESLint();
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((m) => /restricted-imports|mechaboard\//.test(m.ruleId ?? ""))
    .map((m) => m.message);
}

// Loading ESLint and its plugins takes seconds.
describe("code boundaries", { timeout: 60_000 }, () => {
  it("only tenant.ts, identity.ts, pilot.ts and forms.ts reach the database client", async () => {
    const use =
      'import { checkedClient } from "@/server/db/client";\nvoid checkedClient;\n';
    expect(await problems("src/server/modules/shops/x.ts", use)).toHaveLength(
      1,
    );
    expect(await problems("src/app/x/page.tsx", use)).toHaveLength(1);
    expect(await problems("src/server/db/tenant.ts", use)).toEqual([]);
    expect(await problems("src/server/db/identity.ts", use)).toEqual([]);
    expect(await problems("src/server/db/pilot.ts", use)).toEqual([]);
    expect(await problems("src/server/db/forms.ts", use)).toEqual([]);
    expect(await problems("src/server/actions/once.ts", use)).toHaveLength(1);
  });

  it("withShop and savePilotRequest are for src/server/modules only", async () => {
    for (const name of ["withShop", "savePilotRequest"]) {
      const use = `import { ${name} } from "@/server/db";\nvoid ${name};\n`;
      expect(await problems("src/server/auth/x.ts", use)).toHaveLength(1);
      expect(await problems("src/server/actions/x.ts", use)).toHaveLength(1);
      expect(await problems("src/server/modules/shops/x.ts", use)).toEqual([]);
    }
  });

  it("pages, actions and routes read data through src/server/modules", async () => {
    const identity =
      'import { profileOf } from "@/server/db/identity";\nvoid profileOf;\n';
    expect(await problems("src/app/x/page.tsx", identity)).toHaveLength(1);
    expect(await problems("src/app/auth/x/route.ts", identity)).toHaveLength(1);
    expect(await problems("src/server/modules/x.ts", identity)).toEqual([]);
    expect(await problems("src/server/auth/session.ts", identity)).toEqual([]);
    const errors =
      'import { TenantError } from "@/server/db";\nvoid TenantError;\n';
    expect(await problems("src/app/x/actions.ts", errors)).toHaveLength(1);
  });

  it('a "use client" file never imports from @/server, not even a type', async () => {
    const client = (line: string) => `"use client";\n${line}\n`;
    const refused =
      'A "use client" file never imports from src/server, not even a type.';
    expect(
      await problems(
        "src/app/x/Thing.tsx",
        client(
          'import type { Role } from "@/server/db";\nexport type R = Role;',
        ),
      ),
    ).toContain(refused);
    expect(
      await problems(
        "src/server/x/Thing.tsx",
        client('import { logStep } from "../log";\nvoid logStep;'),
      ),
    ).toEqual([refused]);
    expect(
      await problems(
        "src/app/x/Thing.tsx",
        client('import { can } from "@/shared/permissions";\nvoid can;'),
      ),
    ).toEqual([]);
  });

  it("shared code never imports from @/server", async () => {
    const use = 'import { logStep } from "@/server/log";\nvoid logStep;\n';
    expect(await problems("src/shared/x.ts", use)).toHaveLength(1);
    expect(await problems("src/lib/x.ts", use)).toHaveLength(1);
  });

  it("holds for relative imports, resolved before they are checked", async () => {
    const shop =
      'import { withShop } from "../../../server/db";\nvoid withShop;\n';
    expect(await problems("src/app/(app)/app/page.tsx", shop)).toHaveLength(1);
    expect(await problems("src/server/auth/x/y.ts", shop)).toHaveLength(1);
    expect(await problems("src/server/modules/x/y.ts", shop)).toEqual([]);
    const client =
      'import { checkedClient } from "./client";\nvoid checkedClient;\n';
    expect(await problems("src/server/db/index.ts", client)).toHaveLength(1);
    expect(await problems("src/server/db/tenant.ts", client)).toEqual([]);
    const shared = 'import { logStep } from "../server/log";\nvoid logStep;\n';
    expect(await problems("src/shared/x.ts", shared)).toHaveLength(1);
  });

  it("holds for dynamic imports", async () => {
    const db = 'export const db = () => import("@/server/db");\n';
    expect(await problems("src/app/x/page.tsx", db)).toHaveLength(1);
    expect(await problems("src/server/auth/x.ts", db)).toHaveLength(1);
    expect(await problems("src/server/modules/x.ts", db)).toEqual([]);
    const allowed =
      'export const m = () => import("@/server/modules/shops/admin");\n';
    expect(await problems("src/app/x/page.tsx", allowed)).toEqual([]);
  });

  it("holds for an alias spelled another way", async () => {
    const use =
      'import { checkedClient } from "@/server/db/./client";\nvoid checkedClient;\n';
    expect(await problems("src/server/modules/x.ts", use)).toHaveLength(1);
    expect(await problems("src/server/db/tenant.ts", use)).toEqual([]);
    expect(await problems("src/server/db/identity.ts", use)).toEqual([]);
  });
});

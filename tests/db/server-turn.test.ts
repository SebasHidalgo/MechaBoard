import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { serverTurn } from "../../tools/db/server-turn.mjs";

// This file holds a turn beside the others (support/server-turn.ts), as another suite on the same server would.
const elsewhere = (database: string) => {
  const url = new URL(process.env.DIRECT_URL!);
  url.pathname = `/${database}`;
  return url.toString();
};

it("whoever changes the server's roles waits for every suite, whichever database it runs on", async () => {
  for (const url of [process.env.DIRECT_URL!, elsewhere("another")])
    await expect(serverTurn(url, true, "300ms")).rejects.toMatchObject({
      code: "55P03",
    });
});

it("suites that only use the roles run side by side", async () => {
  // A turn of its own: behind a suite that waits to run alone, no other one starts.
  const own = randomUUID();
  const ends = [
    await serverTurn(process.env.DIRECT_URL!, false, "300ms", own),
    await serverTurn(elsewhere("another"), false, "300ms", own),
  ];
  await Promise.all(ends.map((end) => end()));
});

// Prints what makes the sign-in e2e save pictures of the screens a change's own specs see (docs/deploy.md §5.10); nothing when it touches none.
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { changedSince } from "./changed.mjs";

/** @param {string[] | null} files */
export const shotSpecs = (files) =>
  (files ?? [])
    .filter((f) => /^tests\/auth-e2e\/[^/]+\.spec\.ts$/.test(f))
    .map((f) => basename(f));

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const specs = shotSpecs(changedSince(process.argv[2]));
  if (specs.length)
    console.log(`AUTH_SHOTS=pantallas\nAUTH_SHOTS_OF=${specs.join(",")}`);
}

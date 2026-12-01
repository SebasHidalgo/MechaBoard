// Fails the build when a server function traces the project's own files (docs/deploy.md §14).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** @param {string} dir @returns {string[]} */
const traces = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const path = join(dir, d.name);
    if (d.isDirectory()) return traces(path);
    return d.name.endsWith(".nft.json") ? [path] : [];
  });

/** Each function that carries files from outside node_modules and the build's output. @param {string} dist @param {string} root */
export function strayTraces(dist, root) {
  const inside = (/** @type {string} */ from, /** @type {string} */ path) => {
    const rel = relative(from, path);
    return rel !== "" && !rel.startsWith("..") && !rel.includes(":");
  };
  const modules = join(root, "node_modules");
  return traces(join(dist, "server"))
    .sort()
    .flatMap((trace) => {
      const { files } = JSON.parse(readFileSync(trace, "utf8"));
      const stray = /** @type {string[]} */ (files)
        .map((f) => resolve(dirname(trace), f))
        .filter((f) => !inside(dist, f) && !inside(modules, f))
        .map((f) => relative(root, f).replaceAll("\\", "/"))
        .sort();
      const fn = relative(dist, trace)
        .replace(/\.nft\.json$/, "")
        .replaceAll("\\", "/");
      return stray.length ? [{ fn, files: stray }] : [];
    });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dist = resolve(process.env.NEXT_DIST_DIR || ".next");
  const stray = strayTraces(dist, process.cwd());
  if (stray.length) {
    console.error(
      `${stray.length} server function(s) carry the project's own files, so each deploys far more than it runs:`,
    );
    for (const { fn, files } of stray)
      console.error(
        `  ${fn}: ${files.slice(0, 5).join(", ")}${files.length > 5 ? `, and ${files.length - 5} more` : ""}`,
      );
    console.error(
      "Look for Turbopack's warning above (usually a file read whose path is built at run time) and remove its cause.",
    );
    process.exit(1);
  }
  console.log("Server functions carry only dependencies and build output.");
}

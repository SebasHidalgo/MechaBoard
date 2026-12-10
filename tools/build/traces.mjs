// Which server functions carry the project's own files (docs/deploy.md §5.11).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** @param {string} dir @returns {string[]} */
const traces = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const path = join(dir, d.name);
    if (d.isDirectory()) return traces(path);
    return d.name.endsWith(".nft.json") ? [path] : [];
  });

/** @param {string} from @param {string} path */
const inside = (from, path) => {
  const rel = relative(from, path);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
};

/** Each function that carries files from outside node_modules and the build's output. @param {string} dist @param {string} root */
export function strayTraces(dist, root) {
  const found = traces(join(dist, "server")).sort();
  if (!found.length)
    throw new Error(
      `No trace (.nft.json) under ${join(dist, "server")}: nothing was checked.`,
    );
  const modules = join(root, "node_modules");
  return found.flatMap((trace) => {
    const fn = relative(dist, trace)
      .replace(/\.nft\.json$/, "")
      .replaceAll("\\", "/");
    const { files } = JSON.parse(readFileSync(trace, "utf8"));
    if (!Array.isArray(files))
      throw new Error(`${fn}: its trace has no list of files.`);
    const stray = /** @type {string[]} */ (files)
      .map((f) => resolve(dirname(trace), f))
      .filter((f) => !inside(dist, f) && !inside(modules, f))
      .map((f) => relative(root, f).replaceAll("\\", "/"))
      .sort();
    return stray.length ? [{ fn, files: stray }] : [];
  });
}

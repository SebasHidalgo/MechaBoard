// The code email Supabase Auth sends, filled from the repo: the name and contact address from
// src/lib/brand.ts, the colours from the design tokens. auth:sync uploads it to the hosted project;
// local-stack writes it to FILLED, which the local stack reads (supabase/config.jsonc).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const TEMPLATE = "supabase/auth/templates/code.html";
export const FILLED = "supabase/.temp/code-email.html";

/** @param {string} html @param {string} [root] */
export function fillTemplate(html, root = ".") {
  const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
  const brand = readFileSync(join(root, "src/lib/brand.ts"), "utf8");
  const field = (k) => brand.match(new RegExp(`${k}:\\s*"([^"]+)"`))[1];
  const out = html
    .replaceAll("%brand%", field("name"))
    .replaceAll("%email%", field("email"))
    .replace(/%(color-[a-z-]+)%/g, (_, t) => {
      const m = css.match(new RegExp(`--${t}:\\s*(#[0-9a-fA-F]{3,8})`));
      if (!m) throw new Error(`Unknown token --${t}`);
      return m[1];
    });
  const left = out.match(/%[a-z-]+%/);
  if (left)
    throw new Error(`Unfilled placeholder ${left[0]} in the code email`);
  return out;
}

/** Writes the filled code email for the local stack. @param {string} [root] */
export function writeFilled(root = ".") {
  const path = join(root, FILLED);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    fillTemplate(readFileSync(join(root, TEMPLATE), "utf8"), root),
  );
}

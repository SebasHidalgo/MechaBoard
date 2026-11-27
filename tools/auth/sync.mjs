// Applies supabase/auth/ to the Supabase project through the Management API.
// pnpm auth:sync            dry run: prints what would change (never a secret)
// pnpm auth:sync --apply    writes it
// Calls only GET and PATCH /v1/projects/{ref}/config/auth. Secrets come from .env.local only.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv as parseDotenv } from "node:util";
import { parseEnv, scriptSchema } from "../../src/lib/env.mjs";

// Parsed from the file, not process.env: a variable exported in the shell never replaces it.
if (!existsSync(".env.local")) {
  console.error("auth:sync reads .env.local, which does not exist.");
  process.exit(1);
}
const env = parseEnv(
  scriptSchema,
  ".env.local for auth:sync",
  [
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_ACCESS_TOKEN",
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "RESEND_SMTP_KEY",
    "APP_EMAIL_FROM",
  ],
  parseDotenv(readFileSync(".env.local", "utf8")),
);
const apply = process.argv.includes("--apply");

const DIR = "supabase/auth";
const cfg = JSON.parse(readFileSync(join(DIR, "config.json"), "utf8"));
const ref = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const API = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = {
  Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`,
  "Content-Type": "application/json",
};

// Template colours come from the design tokens and the name from brand.ts, never hardcoded.
const css = readFileSync("src/app/globals.css", "utf8");
const brand = readFileSync("src/lib/brand.ts", "utf8").match(
  /name:\s*"([^"]+)"/,
)[1];
const fill = (html) =>
  html.replaceAll("%brand%", brand).replace(/%(color-[a-z-]+)%/g, (_, t) => {
    const m = css.match(new RegExp(`--${t}:\\s*(#[0-9a-fA-F]{3,8})`));
    if (!m) throw new Error(`Unknown token --${t}`);
    return m[1];
  });
const template = (name) =>
  fill(readFileSync(join(DIR, cfg.templates[name].file), "utf8"));

const desired = {
  site_url: cfg.site_url,
  uri_allow_list: cfg.redirect_allow_list.join(","),
  external_email_enabled: cfg.email.enabled,
  mailer_otp_length: cfg.email.otp_length,
  mailer_otp_exp: cfg.email.otp_expiry_seconds,
  rate_limit_email_sent: cfg.email.max_emails_per_hour,
  external_phone_enabled: cfg.phone.enabled,
  smtp_host: cfg.smtp.host,
  smtp_port: cfg.smtp.port,
  smtp_user: cfg.smtp.user,
  // The same sender as every email the app sends.
  smtp_admin_email:
    cfg.smtp.sender_email === "APP_EMAIL_FROM"
      ? env.APP_EMAIL_FROM
      : cfg.smtp.sender_email,
  smtp_sender_name:
    cfg.smtp.sender_name === "brand" ? brand : cfg.smtp.sender_name,
  mailer_subjects_magic_link: cfg.templates.magic_link.subject,
  mailer_templates_magic_link_content: template("magic_link"),
  mailer_subjects_confirmation: cfg.templates.confirmation.subject,
  mailer_templates_confirmation_content: template("confirmation"),
  external_google_enabled: cfg.google.enabled,
  external_google_client_id: env.GOOGLE_OAUTH_CLIENT_ID,
};
// Written on every apply; the API never returns them in the clear, so they cannot be diffed.
const secrets = {
  smtp_pass: env.RESEND_SMTP_KEY,
  external_google_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
};

const get = async () => {
  const r = await fetch(API, { headers });
  if (!r.ok) throw new Error(`GET config/auth: ${r.status}`);
  return r.json();
};
const show = (k, v) =>
  /_content$/.test(k)
    ? `(template, ${String(v ?? "").length} chars)`
    : k === "external_google_client_id"
      ? v
        ? "(set)"
        : "(empty)"
      : JSON.stringify(v);

const current = await get();
const changes = Object.entries(desired).filter(([k, v]) => current[k] !== v);
console.log(
  `Project ${ref.slice(0, 4)}…: ${changes.length} setting(s) differ.`,
);
for (const [k, v] of changes)
  console.log(`  ${k}: ${show(k, current[k])} → ${show(k, v)}`);
for (const k of Object.keys(secrets))
  console.log(`  ${k}: (secret, ${current[k] ? "replaced" : "set"} on apply)`);

// Exit codes via process.exitCode: process.exit() while fetch sockets close crashes Node on Windows.
async function write() {
  const body = { ...Object.fromEntries(changes), ...secrets };
  const r = await fetch(API, {
    method: "PATCH",
    headers,
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    // The error body can echo submitted fields, so only its status is shown.
    console.error(`PATCH config/auth failed: ${r.status}`);
    process.exitCode = 1;
    return;
  }
  // The PATCH answers with the new config; a GET right after can still return the old one.
  const after = await r.json();
  const still = Object.entries(desired).filter(([k, v]) => after[k] !== v);
  if (still.length) {
    console.error(
      `Applied, but ${still.length} setting(s) still differ: ${still.map(([k]) => k).join(", ")}`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `Applied: ${changes.length} setting(s) and ${Object.keys(secrets).length} secret(s).`,
  );
}
if (apply) await write();
else console.log("Dry run. Run with --apply to write these settings.");

// pnpm auth:sync [--apply]: dry run, or writes supabase/auth/ to the hosted project (docs/deploy.md §6).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv, scriptSchema } from "../../src/lib/env.mjs";
import { openHosted } from "../hosted/hosted.mjs";
import { fillTemplate } from "./template.mjs";

const NEEDS = [
  "SUPABASE_ACCESS_TOKEN",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "RESEND_SMTP_KEY",
  "APP_EMAIL_FROM",
];
const opened = await openHosted({ needs: NEEDS, what: "pnpm auth:sync" }).catch(
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
const env = parseEnv(
  scriptSchema,
  ".env.hosted for auth:sync",
  NEEDS,
  opened.env,
);
const ref = opened.ref;
const apply = process.argv.includes("--apply");

const DIR = "supabase/auth";
const cfg = JSON.parse(readFileSync(join(DIR, "config.json"), "utf8"));
const API = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = {
  Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`,
  "Content-Type": "application/json",
};

// The name for the SMTP sender; the template itself is filled by template.mjs.
const brand = readFileSync("src/lib/brand.ts", "utf8").match(
  /name:\s*"([^"]+)"/,
)[1];
const template = (name) =>
  fillTemplate(readFileSync(join(DIR, cfg.templates[name].file), "utf8"));

const desired = {
  site_url: cfg.site_url,
  uri_allow_list: cfg.redirect_allow_list.join(","),
  external_email_enabled: cfg.email.enabled,
  // Invitations found by address trust the verified one: no address counts as verified without its code.
  mailer_autoconfirm: !cfg.email.confirm_email,
  mailer_otp_length: cfg.email.otp_length,
  mailer_otp_exp: cfg.email.otp_expiry_seconds,
  rate_limit_email_sent: cfg.email.max_emails_per_hour,
  smtp_max_frequency: cfg.email.min_seconds_between_codes,
  external_phone_enabled: cfg.phone.enabled,
  // Administración's second factor: authenticator apps (docs/deploy.md, "Two factors").
  mfa_totp_enroll_enabled: cfg.mfa.totp,
  mfa_totp_verify_enabled: cfg.mfa.totp,
  mfa_max_enrolled_factors: cfg.mfa.max_enrolled_factors,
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
  // Deploy the function first (docs/deploy.md, section 5): with the hook on and no function, every sign-up fails.
  hook_before_user_created_enabled: cfg.hooks.before_user_created.enabled,
  hook_before_user_created_uri: cfg.hooks.before_user_created.uri,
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

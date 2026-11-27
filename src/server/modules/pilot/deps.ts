import "server-only";
import { createHmac } from "node:crypto";
import { appendFileSync } from "node:fs";
import { Resend } from "resend";
import { withAdvisoryLock } from "@/server/db";
import { envelope, fakeBoundary } from "@/server/email/boundary";
import { logFailure, logStep } from "@/server/log";
import type { PilotDeps, PilotRecord } from "./submit";

export function hashIp(ip: string) {
  // e2e uses a known salt so tests can find their own requests in the fake log.
  const salt = fakeBoundary() ? "e2e-salt" : process.env.IP_HASH_SALT;
  if (!salt) throw new Error("IP_HASH_SALT is not set");
  return createHmac("sha256", salt).update(ip).digest("hex");
}

// A save or a notice that failed is an error in the logs; a dropped request is not.
const log = (event: string, detail: string) =>
  (event.endsWith("_failed") ? logFailure : logStep)(event, { detail });

// On globalThis: the dev server can load this module more than once.
const memory = ((globalThis as { pilotFake?: PilotRecord[] }).pilotFake ??= []);
// Every fake save, email and drop goes to PILOT_FAKE_LOG, so e2e sees what really happened.
const record = (event: string, ipHash: string, detail = "") => {
  const file = process.env.PILOT_FAKE_LOG;
  if (file)
    appendFileSync(file, `${JSON.stringify({ event, ipHash, detail })}\n`);
};
const fake = (ipHash: string): PilotDeps => ({
  now: Date.now,
  // No await between the count and the push: atomic on Node's single thread.
  saveWithinQuota: async (r, since, max) => {
    const n = memory.filter(
      (m) => m.ipHash === r.ipHash && m.consentAt >= since,
    ).length;
    if (n >= max) return false;
    memory.push(r);
    record("saved", ipHash, r.mecanicos);
    return true;
  },
  notify: async () => record("emailed", ipHash),
  log: (event, detail) => {
    log(event, detail);
    record(event, ipHash, detail);
  },
});

// Under one lock per IP hash: concurrent requests from the same IP never interleave the count and
// the insert.
/** @internal */
export function saveWithinQuota(r: PilotRecord, since: Date, max: number) {
  return withAdvisoryLock(r.ipHash, async (tx) => {
    const n = await tx.pilotRequest.count({
      where: { ipHash: r.ipHash, createdAt: { gte: since } },
    });
    if (n >= max) return false;
    await tx.pilotRequest.create({
      data: {
        name: r.nombre,
        shop: r.taller,
        whatsapp: r.whatsapp,
        mechanics: r.mecanicos,
        consentAt: r.consentAt,
        privacyVersion: r.privacyVersion,
        ipHash: r.ipHash,
      },
    });
    return true;
  });
}

function real(): PilotDeps {
  return {
    now: Date.now,
    saveWithinQuota: (r, since, max) => saveWithinQuota(r, since, max),
    notify: async (r) => {
      const key = process.env.RESEND_API_KEY;
      const to = process.env.LEAD_NOTIFY_EMAIL;
      if (!key || !to) throw new Error("Resend is not configured");
      const { error } = await new Resend(key).emails.send({
        ...envelope(),
        to,
        subject: `Nuevo taller piloto: ${r.taller}`,
        text: [
          `Nombre: ${r.nombre}`,
          `Taller: ${r.taller}`,
          `WhatsApp: ${r.whatsapp} (https://wa.me/506${r.whatsapp.replace("-", "")})`,
          `Mecánicos: ${r.mecanicos}`,
          `Consentimiento: ${r.consentAt.toISOString()} · aviso de privacidad v${r.privacyVersion}`,
        ].join("\n"),
      });
      if (error) throw new Error(error.name);
    },
    log,
  };
}

export const pilotDeps = (ipHash: string): PilotDeps =>
  fakeBoundary() ? fake(ipHash) : real();

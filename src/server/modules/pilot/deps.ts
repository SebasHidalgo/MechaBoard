import { createHmac } from "node:crypto";
import { appendFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Resend } from "resend";
import { PrismaClient } from "@/generated/prisma/client";
import { brand } from "@/lib/brand";
import type { PilotDeps, PilotRecord } from "./submit";

// e2e replaces the database and Resend here, so CI touches no network. Never on Vercel production.
const fakeBoundary = () =>
  process.env.PILOT_FAKE === "1" && process.env.VERCEL_ENV !== "production";

export function hashIp(ip: string) {
  // e2e uses a known salt so tests can find their own requests in the fake log.
  const salt = fakeBoundary() ? "e2e-salt" : process.env.IP_HASH_SALT;
  if (!salt) throw new Error("IP_HASH_SALT is not set");
  return createHmac("sha256", salt).update(ip).digest("hex");
}

const log = (event: string, detail: string) =>
  console.info(JSON.stringify({ event, detail }));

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

const globalDb = globalThis as unknown as { prisma?: PrismaClient };
function db() {
  globalDb.prisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  return globalDb.prisma;
}

// One transaction per IP hash: a transaction-scoped advisory lock serialises concurrent requests
// from the same IP, so the count and the insert can never interleave (works through Supavisor's transaction mode).
export async function saveWithinQuota(
  client: PrismaClient,
  r: PilotRecord,
  since: Date,
  max: number,
) {
  return client.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${r.ipHash}))) AS l`;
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
    saveWithinQuota: (r, since, max) => saveWithinQuota(db(), r, since, max),
    notify: async (r) => {
      const key = process.env.RESEND_API_KEY;
      const to = process.env.LEAD_NOTIFY_EMAIL;
      if (!key || !to) throw new Error("Resend is not configured");
      // No domain yet: onboarding@resend.dev only delivers to the account's own address.
      const { error } = await new Resend(key).emails.send({
        from: `${brand.name} <onboarding@resend.dev>`,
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

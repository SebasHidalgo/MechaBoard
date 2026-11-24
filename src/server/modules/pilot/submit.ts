import {
  HONEYPOT,
  MIN_FILL_MS,
  PRIVACY,
  RATE_LIMIT,
  fieldErrors,
  pilotSchema,
  type FieldErrors,
  type PilotInput,
} from "@/lib/pilot";

export type PilotRecord = Omit<PilotInput, "consentimiento"> & {
  consentAt: Date;
  privacyVersion: string;
  ipHash: string;
};

export type PilotDeps = {
  now: () => number;
  countSince: (ipHash: string, since: Date) => Promise<number>;
  save: (record: PilotRecord) => Promise<void>;
  notify: (record: PilotRecord) => Promise<void>;
  // Never receives personal data: only a fixed event name and an error kind.
  logError: (event: string, kind: string) => void;
};

export type PilotState =
  | { status: "idle" }
  | { status: "ok" }
  | { status: "invalid"; errors: FieldErrors }
  | { status: "limited" }
  | { status: "error" };

export async function submitPilot(
  form: Record<string, unknown>,
  ipHash: string,
  deps: PilotDeps,
): Promise<PilotState> {
  // Bots get the same answer as people, so they learn nothing.
  const started = form.inicio ? Number(form.inicio) : NaN;
  const tooFast =
    !Number.isFinite(started) || deps.now() - started < MIN_FILL_MS;
  if (String(form[HONEYPOT] ?? "") !== "" || tooFast) return { status: "ok" };

  const parsed = pilotSchema.safeParse(form);
  if (!parsed.success)
    return { status: "invalid", errors: fieldErrors(parsed.error) };

  const since = new Date(deps.now() - RATE_LIMIT.windowMs);
  if ((await deps.countSince(ipHash, since)) >= RATE_LIMIT.max)
    return { status: "limited" };

  const { nombre, taller, whatsapp, mecanicos } = parsed.data;
  const record: PilotRecord = {
    nombre,
    taller,
    whatsapp,
    mecanicos,
    consentAt: new Date(deps.now()),
    privacyVersion: PRIVACY.version,
    ipHash,
  };
  try {
    await deps.save(record);
  } catch (e) {
    deps.logError("pilot.save_failed", kind(e));
    return { status: "error" };
  }
  // The request is already saved; a failed email only gets logged.
  try {
    await deps.notify(record);
  } catch (e) {
    deps.logError("pilot.notify_failed", kind(e));
  }
  return { status: "ok" };
}

const kind = (e: unknown) =>
  e instanceof Error ? e.name : typeof e === "string" ? "string" : "unknown";

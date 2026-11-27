import "server-only";
import {
  HONEYPOT,
  PRIVACY,
  RATE_LIMIT,
  fieldErrors,
  pilotSchema,
  type PilotInput,
  type FieldErrors,
} from "@/lib/pilot";

// What submitPilot answers; the action turns it into an ActionResult.
type PilotState =
  | { status: "ok" }
  | { status: "invalid"; errors: FieldErrors }
  | { status: "limited" }
  | { status: "error" };

export type PilotRecord = Omit<PilotInput, "consentimiento"> & {
  consentAt: Date;
  privacyVersion: string;
  ipHash: string;
};

export type PilotDeps = {
  now: () => number;
  // Counts this IP hash's requests since `since` and saves only below `max`, atomically per IP hash.
  // Returns false when the quota is full.
  saveWithinQuota: (
    record: PilotRecord,
    since: Date,
    max: number,
  ) => Promise<boolean>;
  notify: (record: PilotRecord) => Promise<void>;
  // Never receives personal data: only a fixed event name and a reason or error kind.
  log: (event: string, detail: string) => void;
};

export async function submitPilot(
  form: Record<string, unknown>,
  ipHash: string,
  deps: PilotDeps,
): Promise<PilotState> {
  // Only a sure bot is dropped silently: it gets the same answer as a person, and the drop is logged.
  if (String(form[HONEYPOT] ?? "") !== "") {
    deps.log("pilot.dropped", "honeypot");
    return { status: "ok" };
  }

  const parsed = pilotSchema.safeParse(form);
  if (!parsed.success)
    return { status: "invalid", errors: fieldErrors(parsed.error) };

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
  // A failed quota check or insert never saves and never emails.
  let saved: boolean;
  try {
    const since = new Date(deps.now() - RATE_LIMIT.windowMs);
    saved = await deps.saveWithinQuota(record, since, RATE_LIMIT.max);
  } catch (e) {
    deps.log("pilot.save_failed", kind(e));
    return { status: "error" };
  }
  if (!saved) {
    deps.log("pilot.dropped", "rate_limit");
    return { status: "limited" };
  }
  // The request is already saved; a failed email only gets logged.
  try {
    await deps.notify(record);
  } catch (e) {
    deps.log("pilot.notify_failed", kind(e));
  }
  return { status: "ok" };
}

const kind = (e: unknown) =>
  e instanceof Error ? e.name : typeof e === "string" ? "string" : "unknown";

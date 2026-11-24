import { describe, expect, it, vi } from "vitest";
import { HONEYPOT, PRIVACY, pilotSchema } from "@/lib/pilot";
import {
  submitPilot,
  type PilotDeps,
  type PilotRecord,
} from "@/server/modules/pilot/submit";

// Ñ sample data only: never real people.
const T0 = 1_800_000_000_000;
const valid = {
  nombre: "  Ñandú Muñoz ",
  taller: "Taller Ñ Sample",
  whatsapp: "+506 8123-4567",
  mecanicos: "3-5",
  consentimiento: "si",
  [HONEYPOT]: "",
};

// prior: requests this IP hash already made within the window.
function deps(over: Partial<PilotDeps> = {}, prior = 0) {
  const saved: PilotRecord[] = [];
  const d: PilotDeps = {
    now: () => T0,
    // Atomic like the real one: no await between the count and the save.
    saveWithinQuota: vi.fn(async (r, _since, max) => {
      if (prior + saved.length >= max) return false;
      saved.push(r);
      return true;
    }),
    notify: vi.fn(async () => {}),
    log: vi.fn(),
    ...over,
  };
  return { d, saved };
}

describe("pilot schema", () => {
  it("trims names and normalises the WhatsApp number", () => {
    const r = pilotSchema.parse(valid);
    expect(r.nombre).toBe("Ñandú Muñoz");
    expect(r.whatsapp).toBe("8123-4567");
  });
  it.each(["81234567", "8123 4567", "(506) 6123-4567", "50681234567"])(
    "accepts %s",
    (w) =>
      expect(pilotSchema.safeParse({ ...valid, whatsapp: w }).success).toBe(
        true,
      ),
  );
  it("explains that a landline has no WhatsApp", () => {
    const r = pilotSchema.safeParse({ ...valid, whatsapp: "2222-3333" });
    expect(r.error?.issues[0].message).toMatch(/fijo/);
  });
  it.each(["   ", ""])("rejects a blank name %j", (nombre) => {
    expect(pilotSchema.safeParse({ ...valid, nombre }).success).toBe(false);
  });
  it("rejects an unknown mechanics range", () => {
    expect(pilotSchema.safeParse({ ...valid, mecanicos: "99" }).success).toBe(
      false,
    );
  });
  it("cannot be sent without consent", () => {
    const r = pilotSchema.safeParse({ ...valid, consentimiento: undefined });
    expect(r.error?.issues[0].path).toEqual(["consentimiento"]);
  });
});

describe("submitPilot", () => {
  it("saves with the consent time and notice version, then emails", async () => {
    const { d, saved } = deps();
    expect(await submitPilot(valid, "h1", d)).toEqual({ status: "ok" });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      nombre: "Ñandú Muñoz",
      whatsapp: "8123-4567",
      consentAt: new Date(T0),
      privacyVersion: PRIVACY.version,
      ipHash: "h1",
    });
    expect(saved[0]).not.toHaveProperty("consentimiento");
    expect(d.notify).toHaveBeenCalledOnce();
  });

  it("a filled honeypot looks like success but saves nothing", async () => {
    const { d, saved } = deps();
    const r = await submitPilot(
      { ...valid, [HONEYPOT]: "http://spam" },
      "h1",
      d,
    );
    expect(r).toEqual({ status: "ok" });
    expect(saved).toHaveLength(0);
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.log).toHaveBeenCalledWith("pilot.dropped", "honeypot");
  });

  it("there is no fill-time check: an instant, autofilled send is saved", async () => {
    const { d, saved } = deps();
    expect(await submitPilot(valid, "h1", d)).toEqual({ status: "ok" });
    expect(saved).toHaveLength(1);
  });

  it("accepts more than 10 mechanics", () => {
    expect(pilotSchema.parse({ ...valid, mecanicos: "11+" }).mecanicos).toBe(
      "11+",
    );
  });

  it("allows 5 requests per hour per IP hash, then refuses", async () => {
    const { d, saved } = deps({}, 5);
    expect(await submitPilot(valid, "h1", d)).toEqual({ status: "limited" });
    expect(saved).toHaveLength(0);
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.log).toHaveBeenCalledWith("pilot.dropped", "rate_limit");
    expect(d.saveWithinQuota).toHaveBeenCalledWith(
      expect.objectContaining({ ipHash: "h1" }),
      new Date(T0 - 3_600_000),
      5,
    );
    const four = deps({}, 4);
    expect(await submitPilot(valid, "h1", four.d)).toEqual({ status: "ok" });
  });

  it("8 concurrent sends from one IP: 5 saved and emailed, 3 refused", async () => {
    const { d, saved } = deps();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => submitPilot(valid, "h1", d)),
    );
    expect(results.filter((r) => r.status === "ok")).toHaveLength(5);
    expect(results.filter((r) => r.status === "limited")).toHaveLength(3);
    expect(saved).toHaveLength(5);
    expect(d.notify).toHaveBeenCalledTimes(5);
  });

  it("returns field errors and saves nothing when invalid", async () => {
    const { d } = deps();
    const r = await submitPilot({ ...valid, whatsapp: "123" }, "h1", d);
    expect(r.status).toBe("invalid");
    expect(d.saveWithinQuota).not.toHaveBeenCalled();
  });

  it("a failed email keeps the request and logs no personal data", async () => {
    const { d, saved } = deps({
      notify: vi.fn(async () => {
        throw new Error("Ñandú Muñoz 8123-4567");
      }),
    });
    expect(await submitPilot(valid, "h1", d)).toEqual({ status: "ok" });
    expect(saved).toHaveLength(1);
    expect(d.log).toHaveBeenCalledWith("pilot.notify_failed", "Error");
    expect(JSON.stringify(vi.mocked(d.log).mock.calls)).not.toMatch(
      /Ñandú|8123/,
    );
  });

  it("a failed quota check or save is an error the person sees; nothing is saved or emailed", async () => {
    const { d, saved } = deps({
      saveWithinQuota: vi.fn(async () => {
        throw new Error("count failed for Ñandú");
      }),
    });
    expect(await submitPilot(valid, "h1", d)).toEqual({ status: "error" });
    expect(saved).toHaveLength(0);
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.log).toHaveBeenCalledWith("pilot.save_failed", "Error");
  });
});

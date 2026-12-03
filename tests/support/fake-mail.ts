import { readFileSync } from "node:fs";

// The last email of a kind the server "sent" to an address (faked into PILOT_FAKE_LOG), and its link.
export function emailedLink(to: string, event = "invitation_emailed") {
  const lines = readFileSync(process.env.PILOT_FAKE_LOG!, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { event: string; to?: string; link?: string });
  const hit = [...lines]
    .reverse()
    .find((l) => l.event === event && l.to === to);
  if (!hit?.link) throw new Error(`No ${event} email to ${to} in the fake log`);
  return hit.link;
}

// Every email of a kind the server "sent" to an address, oldest first.
export function emailed(to: string, event: string) {
  return readFileSync(process.env.PILOT_FAKE_LOG!, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { event: string; to?: string; link?: string })
    .filter((l) => l.event === event && l.to === to);
}

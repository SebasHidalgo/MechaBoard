import { readFileSync } from "node:fs";

// The last invitation email the server "sent" to an address (faked into PILOT_FAKE_LOG).
export function emailedLink(to: string) {
  const lines = readFileSync(process.env.PILOT_FAKE_LOG!, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { event: string; to?: string; link?: string });
  const hit = [...lines]
    .reverse()
    .find((l) => l.event === "invitation_emailed" && l.to === to);
  if (!hit?.link)
    throw new Error(`No invitation email to ${to} in the fake log`);
  return hit.link;
}

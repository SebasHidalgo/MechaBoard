import "server-only";
import { appendFileSync } from "node:fs";
import { Resend } from "resend";
import { envelope, fakeBoundary, fromAddress } from "./boundary";

class EmailSendError extends Error {
  name = "EmailSendError";
}

type Mail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string;
};

// Sends it, or logs it under the e2e fakes (an address starting "no-llega" fails). Throws EmailSendError when Resend refuses.
export async function sendMail(
  m: Mail,
  fake: { event: string; link?: string },
) {
  if (fakeBoundary()) {
    if (m.to.startsWith("no-llega"))
      throw new EmailSendError("fake send refused");
    const file = process.env.PILOT_FAKE_LOG;
    if (file)
      appendFileSync(
        file,
        `${JSON.stringify({ event: fake.event, to: m.to, ...(fake.link && { link: fake.link }) })}\n`,
      );
    return;
  }
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new EmailSendError("RESEND_API_KEY is not set");
  const { fromName, ...mail } = m;
  const { error } = await new Resend(key).emails.send({
    ...envelope(fromName),
    ...mail,
  });
  if (error) throw new EmailSendError(error.message);
}

// Off Vercel, a mail that must never reach a real address goes to the local stack's Mailpit or nowhere (an address starting "no-llega" fails).
export async function sendToTestMailbox(m: Mail) {
  if (m.to.startsWith("no-llega"))
    throw new EmailSendError("test send refused");
  const url = process.env.MAILPIT_URL;
  if (!url) throw new EmailSendError("MAILPIT_URL is not set");
  const sent = await fetch(new URL("/api/v1/send", url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      From: { Email: fromAddress(), Name: m.fromName },
      To: [{ Email: m.to }],
      Subject: m.subject,
      Text: m.text,
      HTML: m.html,
    }),
  });
  if (!sent.ok) throw new EmailSendError(`test mailbox: ${sent.status}`);
}

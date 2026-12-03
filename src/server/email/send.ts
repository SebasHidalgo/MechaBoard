import "server-only";
import { appendFileSync } from "node:fs";
import { Resend } from "resend";
import { envelope, fakeBoundary } from "./boundary";

class EmailSendError extends Error {
  name = "EmailSendError";
}

type Mail = { to: string; subject: string; html: string; text: string };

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
  const { error } = await new Resend(key).emails.send({ ...envelope(), ...m });
  if (error) throw new EmailSendError(error.message);
}

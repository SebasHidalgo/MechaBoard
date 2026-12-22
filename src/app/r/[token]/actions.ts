"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicAction } from "@/server/actions/build";
import { requestOrigin } from "@/server/auth/rules";
import { clientIp } from "@/server/ip";
import {
  checkCode,
  endSession,
  SESSION_COOKIE,
  sendCode,
  sessionCookie,
} from "@/server/modules/receptions/link-access";
import { acceptReceipt } from "@/server/modules/receptions/links";

const TOKEN = /^[\w-]{43}$/;
const token = z.string().regex(TOKEN);
// The forms where the acceptance asks for a new code (F2-J5): each answer goes back there.
const from = z.literal("acepto").optional();
const place = (from: unknown) => (from === "acepto" ? "#acepto" : "");
// Before the scripts, any failure lands on the page with its notice; never what was typed.
const back = (said: string) => (_: unknown, form: FormData) => {
  const t = String(form.get("token") ?? "");
  return TOKEN.test(t) ? `/r/${t}?${said}${place(form.get("from"))}` : "/";
};
const session = async () => (await cookies()).get(SESSION_COOKIE)?.value;

// «Enviarme el código» and «Enviar otro código» (F2-J4), a plain form too: each answer a code in the address, drawn with the page.
export const sendLinkCodeAction = publicAction(
  { schema: z.object({ token, from }), refused: back("codigo=error") },
  async ({ token, from }): Promise<never> => {
    const answer = await sendCode(token, clientIp(await headers()));
    redirect(
      answer === null || answer === "limit"
        ? `/r/${token}`
        : `/r/${token}?codigo=${answer}${place(from)}`,
    );
  },
);

// «Confirmar», or the sixth digit: a right code sets this browser's session for this link alone, 7 days when remembered (F2-J5); the code is never kept, logged nor sent back.
export const confirmLinkCodeAction = publicAction(
  {
    schema: z.object({
      token,
      from,
      code: z.string().max(40),
      remember: z.literal("on").optional(),
    }),
    refused: back("codigo=error"),
  },
  async ({ token, from, code, remember }): Promise<never> => {
    const h = await headers();
    const checked = await checkCode(token, clientIp(h), code, {
      remember: remember === "on",
      current: await session(),
    });
    if (checked === null || checked === "limit") redirect(`/r/${token}`);
    // A wrong code never unticks the box.
    if (checked.answer !== "ok")
      redirect(
        `/r/${token}?codigo=${checked.answer}${remember ? "&recordar=1" : ""}${place(from)}`,
      );
    (await cookies()).set({
      ...sessionCookie(
        token,
        requestOrigin(h)?.protocol === "https:",
        checked.remembered,
      ),
      value: checked.session,
    });
    redirect(`/r/${token}${place(from)}`);
  },
);

// «Salir»: the session ends in the database and the cookie goes.
export const leaveLinkAction = publicAction(
  { schema: z.object({ token }), refused: back("codigo=error") },
  async ({ token }): Promise<never> => {
    await endSession(token, await session());
    (await cookies()).delete({ name: SESSION_COOKIE, path: `/r/${token}` });
    redirect(`/r/${token}?codigo=salio`);
  },
);

// The customer's «Acepto» on their link's page (F2-J3), within their session (F2-J4), a plain form too: each answer is a code in the address, drawn with the page; never the name.
export const acceptReceiptAction = publicAction(
  {
    schema: z.object({
      token,
      name: z.string().max(2000),
      seen: z.string().max(80),
    }),
    once: "receiptAccept",
    refused: back("acepto=error"),
  },
  async ({ token, name, seen }): Promise<never> => {
    const answer = await acceptReceipt(
      token,
      clientIp(await headers()),
      await session(),
      name,
      seen,
    );
    // An ended link, or too many tries: the page says which, as it does for any.
    redirect(
      answer === null || answer === "limit"
        ? `/r/${token}`
        : `/r/${token}?acepto=${answer}${answer === "renovar" ? place("acepto") : ""}`,
    );
  },
);

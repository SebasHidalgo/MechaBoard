"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicAction } from "@/server/actions/build";
import { clientIp } from "@/server/ip";
import { acceptReceipt } from "@/server/modules/receptions/links";

const TOKEN = /^[\w-]{43}$/;

// The customer's «Acepto» on their link's page (F2-J3), a plain form too: each answer is a code in the address, drawn with the page; never the name.
export const acceptReceiptAction = publicAction(
  {
    schema: z.object({
      token: z.string().regex(TOKEN),
      name: z.string().max(2000),
      seen: z.string().max(80),
    }),
    once: "receiptAccept",
    // Before the scripts, any failure lands on the page with its notice; never the name.
    refused: (_, form) => {
      const token = String(form.get("token") ?? "");
      return TOKEN.test(token) ? `/r/${token}?acepto=error` : "/";
    },
  },
  async ({ token, name, seen }): Promise<never> => {
    const answer = await acceptReceipt(
      token,
      clientIp(await headers()),
      name,
      seen,
    );
    // An ended link, or too many tries: the page says which, as it does for any.
    redirect(
      answer === null || answer === "limit"
        ? `/r/${token}`
        : `/r/${token}?acepto=${answer}`,
    );
  },
);

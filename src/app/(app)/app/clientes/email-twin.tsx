"use client";

import { Info } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { checkEmailAction } from "./actions";

type Twin = { existing: { id: string; name: string }; more: number };
// Whole enough to ask about, as the phone's live check waits for its digits.
const WHOLE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const PAUSE = 400;

/** Who else has the email being typed (docs/forms.md, "Live checks"; F2-J5): said under the field, never a refusal, so its link asks before leaving like any other. */
export function useEmailTwin(shopId: string, customerId?: string) {
  const [twin, setTwin] = useState<Twin | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const asked = useRef("");
  useEffect(() => () => clearTimeout(timer.current), []);
  const typed = (value: string) => {
    const email = value.trim().toLowerCase();
    if (email === asked.current) return;
    asked.current = email;
    clearTimeout(timer.current);
    setTwin(null);
    if (!WHOLE.test(email)) return;
    timer.current = setTimeout(async () => {
      const form = new FormData();
      form.set("shopId", shopId);
      form.set("email", email);
      if (customerId) form.set("customerId", customerId);
      const answer = await checkEmailAction(form).catch(() => null);
      // Changed meanwhile: this answer is about an address no longer there.
      if (asked.current === email && answer?.ok) setTwin(answer.data);
    }, PAUSE);
  };
  // The status stays in the page, empty, so a reader hears what comes into it.
  const said = (id: string) => (
    <div role="status" className="contents">
      {twin && (
        <p className="flex items-start gap-1.5 text-app-label">
          <Info
            aria-hidden="true"
            weight="fill"
            className="mt-px size-4.5 shrink-0"
          />
          <span id={id} className="min-w-0 break-words">
            Este correo también lo {twin.more ? "tienen" : "tiene"}{" "}
            <Link
              href={`/app/clientes/${twin.existing.id}`}
              className="py-3 font-bold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
            >
              {twin.existing.name}
            </Link>
            {twin.more > 0 &&
              ` y ${twin.more} ${twin.more === 1 ? "cliente" : "clientes"} más`}
            .
          </span>
        </p>
      )}
    </div>
  );
  return { typed, said, shown: twin !== null };
}

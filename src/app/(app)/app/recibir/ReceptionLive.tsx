"use client";

import { UsersThree } from "@phosphor-icons/react/dist/ssr";
import { useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { forgetCarried } from "@/components/kept-form";
import { LiveRefresh, usePresence } from "@/components/live/live";
import type { Seen } from "@/components/live/hub";
import { placeOf, STEPS, stepOf } from "@/lib/reception";
import { topics } from "@/shared/live";

// A reception two people share (F2-F2): who else has it open and on which step, read from Recibir's address (F2-F4).
const Others = createContext<{
  others: Seen[];
  people: Record<string, string>;
} | null>(null);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function ReceptionLive({
  shopId,
  person,
  since,
  people,
  children,
}: {
  shopId: string;
  person: string;
  // When the layout read: older than a draft opened later, which only fetches more.
  since: number;
  // The names of the shop's people who receive: presence carries ids only.
  people: Record<string, string>;
  children: ReactNode;
}) {
  const params = useSearchParams();
  const id = params.get("recepcion") ?? "";
  const topic = UUID.test(id) ? topics.reception(shopId, id) : null;
  const step = stepOf(params.get("paso")) ?? 0;
  const others = usePresence(topic, person, step);
  // Leaving Recibir: step 8's typed acceptance, carried between its steps, goes (KeptForm's `carry`).
  useEffect(() => forgetCarried, []);
  return (
    <Others value={{ others, people }}>
      {/* Heard before presence opens the channel: a listener that comes later fetches the page again. */}
      {topic && <LiveRefresh key={topic} topic={topic} since={since} />}
      {children}
    </Others>
  );
}

// By the step's place, as the page counts it.
const whereOf = (step: number) => {
  const s = STEPS.find((x) => x.n === step);
  return s ? `en el paso ${placeOf(step)}, ${s.title}` : "en la recepción";
};

const listed = (items: string[]) =>
  `${items.slice(0, -1).join("; ")} y ${items.at(-1)}`;

/** «Ana también está en esta recepción», and where; announced as it changes. */
export function PresenceLine() {
  const c = useContext(Others);
  const seen = c?.others ?? [];
  const named = seen.map((s) => ({
    name: c?.people[s.p] ?? "Alguien",
    where: whereOf(s.step),
  }));
  const text =
    named.length === 1
      ? `${named[0].name} también está en esta recepción, ${named[0].where}.`
      : named.length > 1
        ? `${listed(named.map((n) => `${n.name} (${n.where})`))} también están en esta recepción.`
        : "";
  return (
    <div role="status" className={text ? undefined : "sr-only"}>
      {text && (
        <p
          data-presence
          className="flex items-start gap-2.5 rounded-control border-2 border-border-strong bg-surface-paper px-3.5 py-2.5 text-app-label font-bold"
        >
          <UsersThree
            aria-hidden="true"
            weight="bold"
            className="mt-0.5 size-5 shrink-0"
          />
          <span className="min-w-0 break-words">{text}</span>
        </p>
      )}
    </div>
  );
}

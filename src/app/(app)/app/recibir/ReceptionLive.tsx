"use client";

import { UsersThree } from "@phosphor-icons/react/dist/ssr";
import { useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { forgetCarried } from "@/components/kept-form";
import { LiveRefresh, usePresence } from "@/components/live/live";
import type { Seen } from "@/components/live/hub";
import { placeOf, STEPS, stepOf } from "@/lib/reception";
import { cn } from "@/lib/utils";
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

/** «Ana también está en esta recepción», and where; announced as it changes. On the step count's row, whose height never changes, so it moves nothing; it shows the name and the step, or the first name and how many more, and reads out the rest (DANOS3). */
export function PresenceLine({ className }: { className?: string }) {
  const c = useContext(Others);
  const seen = c?.others ?? [];
  const named = seen.map((s) => ({
    name: c?.people[s.p] ?? "Alguien",
    where: whereOf(s.step),
  }));
  const step = seen.length === 1 && STEPS.find((s) => s.n === seen[0].step);
  return (
    <div role="status" className={cn("flex min-w-0 items-center", className)}>
      {named.length > 0 && (
        <p
          data-presence
          className="flex min-w-0 items-center gap-1.5 text-app-meta font-bold whitespace-nowrap lg:text-app-label"
        >
          <UsersThree
            aria-hidden="true"
            weight="bold"
            className="size-5 shrink-0"
          />
          {step ? (
            <span className="flex min-w-0">
              <span className="truncate">{named[0].name}</span>
              <span className="shrink-0 whitespace-pre">
                <span className="max-lg:sr-only">
                  {" también está en esta recepción, en el"}
                </span>
                {` paso ${placeOf(step.n)}`}
                <span className="max-xl:sr-only">, {step.title}.</span>
              </span>
            </span>
          ) : (
            <>
              <span aria-hidden="true" className="flex min-w-0">
                <span className="truncate">{named[0].name}</span>
                <span className="shrink-0 whitespace-pre">
                  {named.length > 1 && ` y ${named.length - 1} más`}
                  <span className="max-lg:hidden">
                    {named.length > 1 ? " también están" : " también está"} en
                    esta recepción.
                  </span>
                </span>
              </span>
              <span className="sr-only">
                {named.length === 1
                  ? `${named[0].name} también está en esta recepción.`
                  : `${listed(named.map((n) => `${n.name} (${n.where})`))} también están en esta recepción.`}
              </span>
            </>
          )}
        </p>
      )}
    </div>
  );
}

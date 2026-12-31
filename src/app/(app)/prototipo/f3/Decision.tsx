import { ArrowRight, CaretRight, Scales } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { Decision } from "./decisions";

const COST = { bajo: "plain", medio: "wait", alto: "error" } as const;

function Cost({ d }: { d: Decision }) {
  return (
    <Badge tone={COST[d.cost.level]} size="sm" tail={false}>
      Costo {d.cost.level}
    </Badge>
  );
}

// One decision, the same words on the proposal and in each screen's sheet.
export function DecisionBody({
  d,
  onLeave,
  folded = false,
}: {
  d: Decision;
  onLeave?: () => void;
  // On the proposal: the other options and the cost one tap away, so the 27 can be read on a phone.
  folded?: boolean;
}) {
  const rest = (
    <>
      <div className="grid gap-1.5">
        <h4 className="font-bold">
          {d.others.length > 1 ? "Las otras opciones" : "La otra opción"}
        </h4>
        <ul className="grid gap-2">
          {d.others.map((o) => (
            <li key={o.name} className="max-w-[66ch] text-ink-muted">
              <span className="font-bold text-ink">{o.name}.</span> {o.text}
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-2">
        <h4 className="flex flex-wrap items-center gap-2.5 font-bold">
          Si se escoge mal
          {!folded && <Cost d={d} />}
        </h4>
        <p className="max-w-[66ch] text-ink-muted">{d.cost.text}</p>
      </div>
    </>
  );
  return (
    <div className="grid gap-5">
      <p className="max-w-[62ch] text-app-field font-semibold">{d.question}</p>
      <div className="grid gap-2.5 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-5">
        <h4 className="font-display text-app-heading font-extrabold">
          Lo que recomiendo
        </h4>
        {d.answer.map((p) => (
          <p key={p} className="max-w-[66ch]">
            {p}
          </p>
        ))}
      </div>
      <div className="grid gap-1.5">
        <h4 className="font-bold">Por qué</h4>
        <p className="max-w-[66ch] text-ink-muted">{d.why}</p>
      </div>
      {folded ? (
        <details className="group max-w-[70ch] rounded-control border-2 border-border-field">
          <summary className="flex min-h-tap cursor-pointer list-none items-center gap-3 rounded-control px-3 py-2 font-bold hover:bg-surface-paper [&::-webkit-details-marker]:hidden">
            <CaretRight
              aria-hidden="true"
              weight="bold"
              className="size-4.5 shrink-0 transition-transform duration-(--duration-fast) group-open:rotate-90"
            />
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
              Otras opciones y qué cuesta equivocarse
              <Cost d={d} />
            </span>
          </summary>
          <div className="grid gap-4 px-3 pt-2 pb-4">{rest}</div>
        </details>
      ) : (
        rest
      )}
      {d.lawyer && (
        <p className="flex max-w-[66ch] items-start gap-2.5">
          <Scales
            aria-hidden="true"
            weight="bold"
            className="mt-0.5 size-5 shrink-0"
          />
          <span>
            <span className="font-bold">Para el abogado.</span> {d.lawyer}
          </span>
        </p>
      )}
      {d.see && (
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span className="font-bold">Dónde verlo</span>
          {d.see.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              onClick={onLeave}
              className="inline-flex min-h-tap items-center gap-1.5 font-bold underline underline-offset-4 hover:no-underline"
            >
              {s.label}
              <ArrowRight
                aria-hidden="true"
                weight="bold"
                className="size-4 shrink-0"
              />
            </Link>
          ))}
        </p>
      )}
    </div>
  );
}

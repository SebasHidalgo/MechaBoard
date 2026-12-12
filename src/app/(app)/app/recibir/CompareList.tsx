import {
  FIELD_NAMES,
  shownValue,
  type Other,
  type StepField,
  type StepValues,
} from "@/lib/step-values";

// Two versions of a step, field by field: the other person's, then this person's (the dialog, and its page without scripts).
export function CompareList({
  other,
  fields,
  theirs,
  mine,
}: {
  other: Other;
  fields: readonly StepField[];
  theirs: StepValues;
  mine: StepValues;
}) {
  return (
    <dl className="grid gap-3">
      {fields.map((f) => (
        <div
          key={f}
          className="grid gap-2 rounded-control border-2 border-border-strong bg-surface-raised p-3.5"
        >
          <dt className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
            {FIELD_NAMES[f]}
          </dt>
          <dd className="grid gap-2 sm:grid-cols-2 sm:gap-4">
            <div className="grid content-start gap-0.5">
              <span className="text-app-label text-ink-muted">
                Lo de {other.of}
              </span>
              <span className="break-words whitespace-pre-line">
                {shownValue(f, theirs[f])}
              </span>
            </div>
            <div className="grid content-start gap-0.5 border-t-2 border-border-subtle pt-2 sm:border-t-0 sm:border-l-2 sm:pt-0 sm:pl-4">
              <span className="text-app-label text-ink-muted">Lo suyo</span>
              <span className="font-bold break-words whitespace-pre-line">
                {shownValue(f, mine[f])}
              </span>
            </div>
          </dd>
        </div>
      ))}
    </dl>
  );
}

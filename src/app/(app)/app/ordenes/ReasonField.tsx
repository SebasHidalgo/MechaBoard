import { FieldError } from "@/components/ui/field-error";
import { Textarea } from "@/components/ui/textarea";
import { MOVE_REASON_MAX } from "@/lib/orders";

/** Why an order goes back, or leaves before it is ready. */
export function ReasonField({
  id,
  label,
  hint,
  placeholder,
  value,
  error,
}: {
  id: string;
  label: string;
  hint: string;
  placeholder: string;
  value?: string;
  error?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-app-label font-bold">
        {label}
      </label>
      <Textarea
        id={id}
        name="reason"
        rows={3}
        className="min-h-24"
        required
        maxLength={MOVE_REASON_MAX}
        defaultValue={value}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
      />
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      <p id={`${id}-hint`} className="text-app-label text-ink-muted">
        {hint}
      </p>
    </div>
  );
}

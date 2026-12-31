"use client";

import { DatePicker } from "@/components/ui/date-picker";
import { FieldError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { TimePicker } from "@/components/ui/time-picker";
import { fromFields, isoDay, isoTime, NOW, TODAY } from "./data";

// The estimated date's two fields, as the app has them today.
export function DateTime({
  id,
  value,
  error,
}: {
  id: string;
  value: Date | null;
  error?: string | null;
}) {
  return (
    <div className="grid gap-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <Label htmlFor={`${id}-dia`}>Día</Label>
          <DatePicker
            id={`${id}-dia`}
            name="date"
            today={TODAY}
            min={TODAY}
            defaultValue={value ? isoDay(value) : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
          />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor={`${id}-hora`}>Hora</Label>
          <TimePicker
            id={`${id}-hora`}
            name="time"
            defaultValue={value ? isoTime(value) : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
          />
        </div>
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

/** The two fields as a moment, or what is wrong with them. */
export function readDate(data: FormData): Date | string {
  const day = String(data.get("date") ?? "");
  const time = String(data.get("time") ?? "");
  if (!day || !time) return "Ponga el día y la hora en que puede estar listo.";
  const at = fromFields(day, time);
  return at > NOW ? at : "Esa hora ya pasó. Ponga una de más adelante.";
}

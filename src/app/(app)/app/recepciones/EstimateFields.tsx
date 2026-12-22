"use client";

import { useId, useState } from "react";
import { DatePicker } from "@/components/ui/date-picker";
import { groupLegendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { TimePicker } from "@/components/ui/time-picker";
import { estimateProblem } from "@/lib/acceptance";

// Typing in a picker clears the problem at its field.
export const ESTIMATE_LINKED = { dateText: ["date"], timeText: ["time"] };

/** The estimated date and time (R8, F2-J3; F2-H2's pickers): from today to `max`, as the server and the database hold it. */
export function EstimateFields({
  legend,
  today,
  max,
  sent,
  initial,
  errors,
  setProblem,
  disabled,
}: {
  legend: string;
  // Costa Rica's day, YYYY-MM-DD: no date before it.
  today: string;
  max: string;
  // What the fields start with: as sent and refused, else as saved.
  sent: Record<string, string> | undefined;
  initial?: { date: string; time: string };
  errors: Partial<Record<string, string>>;
  setProblem: (name: string, problem: string | null) => void;
  disabled: boolean;
}) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  // The day chosen: today's times already past can't be chosen.
  const [day, setDay] = useState(sent?.date ?? initial?.date ?? "");
  const said = (name: string) =>
    errors[name] && (
      <FieldError id={id(`${name}-error`)}>{errors[name]}</FieldError>
    );
  const invalid = (name: string) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? id(`${name}-error`) : undefined,
  });
  return (
    <fieldset disabled={disabled} className="grid gap-3">
      <legend className={groupLegendClass}>{legend}</legend>
      <div className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <label htmlFor={id("date")} className="text-app-label font-bold">
            Fecha
          </label>
          <DatePicker
            id={id("date")}
            name="date"
            today={today}
            min={today}
            max={max}
            defaultValue={sent ? sent.date : initial?.date}
            defaultText={sent?.dateText}
            onValue={setDay}
            onProblem={(p) => setProblem("date", estimateProblem.date(p, max))}
            {...invalid("date")}
          />
          {said("date")}
        </div>
        <div className="grid content-start gap-1.5">
          <label htmlFor={id("time")} className="text-app-label font-bold">
            Hora
          </label>
          <TimePicker
            id={id("time")}
            name="time"
            today={day === today}
            defaultValue={sent ? sent.time : initial?.time}
            defaultText={sent?.timeText}
            onProblem={(p) => setProblem("time", estimateProblem.time(p))}
            {...invalid("time")}
          />
          {said("time")}
        </div>
      </div>
    </fieldset>
  );
}

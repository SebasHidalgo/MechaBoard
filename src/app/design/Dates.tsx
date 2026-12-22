"use client";

import { useState } from "react";
import { DatePicker } from "@/components/ui/date-picker";
import { FieldError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { TimePicker } from "@/components/ui/time-picker";
import { estimateProblem } from "@/lib/acceptance";
import { addDays, addMonths } from "@/lib/calendar";

// The guide's date and time: the estimated date's pickers (docs/forms.md, "Dates and times").
export function Dates({ today }: { today: string }) {
  // The guide's last day, as a reception received today would allow.
  const last = addDays(addMonths(today, 12), -1);
  const [day, setDay] = useState("");
  const [problems, setProblems] = useState<{
    date?: string | null;
    time?: string | null;
  }>({});
  const field = (name: "date" | "time") => ({
    "aria-invalid": problems[name] ? true : undefined,
    "aria-describedby": problems[name] ? `d-${name}-err` : undefined,
  });
  return (
    <div className="grid gap-6 sm:max-w-xl sm:grid-cols-2">
      <div className="grid content-start gap-1.5">
        <Label htmlFor="d-date">Fecha</Label>
        <DatePicker
          id="d-date"
          name="date"
          today={today}
          min={today}
          max={last}
          onValue={setDay}
          onProblem={(p) =>
            setProblems((was) => ({
              ...was,
              date: estimateProblem.date(p, last),
            }))
          }
          {...field("date")}
        />
        {problems.date && (
          <FieldError id="d-date-err">{problems.date}</FieldError>
        )}
      </div>
      <div className="grid content-start gap-1.5">
        <Label htmlFor="d-time">Hora</Label>
        <TimePicker
          id="d-time"
          name="time"
          today={day === today}
          onProblem={(p) =>
            setProblems((was) => ({ ...was, time: estimateProblem.time(p) }))
          }
          {...field("time")}
        />
        {problems.time && (
          <FieldError id="d-time-err">{problems.time}</FieldError>
        )}
      </div>
    </div>
  );
}

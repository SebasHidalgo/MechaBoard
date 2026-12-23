"use client";

import { useCallback, useId, useState } from "react";
import { FieldError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { pastedCode } from "@/lib/input-format";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

const clean = (v: string) => v.replace(/\D/g, "").slice(0, 6);

// A six-digit code (sign-in, Administración, a customer's link): one real uncontrolled input; once the scripts run it sits invisible over six plate-style boxes of its size.
export function CodeField({
  label = "Código",
  focus = true,
  lead,
  hint,
  sends,
  digits,
  error,
  onAdopt,
  onDigits,
}: {
  label?: string;
  // Most pages open on this field; one further down waits for the person.
  focus?: boolean;
  // The id of the words that say where the code came from.
  lead: string;
  hint?: string;
  // What the sixth digit does by itself: true only once the scripts run, its room kept until then so nothing moves (F2-K2).
  sends: string;
  digits: string;
  error?: string;
  onAdopt: (digits: string) => void;
  onDigits: (digits: string, input: HTMLInputElement) => void;
}) {
  const scripts = useHydrated();
  const id = useId();
  const [focused, setFocused] = useState(false);
  // A paste with more than 6 digits: said at the field, never cut.
  const [problem, setProblem] = useState<string | null>(null);
  const shown = problem ?? error;
  // Digits typed before the scripts ran reach the boxes; sending them stays the person's tap.
  const adopt = useCallback(
    (input: HTMLInputElement | null) => {
      if (input?.value) onAdopt(clean(input.value));
    },
    [onAdopt],
  );
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <input
          ref={adopt}
          id={id}
          name="code"
          onChange={(e) => {
            const value = clean(e.target.value);
            e.currentTarget.value = value;
            setProblem(null);
            onDigits(value, e.currentTarget);
          }}
          onPaste={(e) => {
            const el = e.currentTarget;
            const text = e.clipboardData.getData("text");
            const value = pastedCode(
              el.value,
              el.selectionStart ?? el.value.length,
              el.selectionEnd ?? el.value.length,
              text,
            );
            e.preventDefault();
            if (value === null) {
              const count = text.replace(/\D/g, "").length;
              setProblem(
                `Lo que pegó tiene ${count} dígitos: el código tiene 6.`,
              );
              return;
            }
            // As typing would: onChange takes it from here, and the form hears it.
            Object.getOwnPropertyDescriptor(
              HTMLInputElement.prototype,
              "value",
            )?.set?.call(el, value);
            el.dispatchEvent(new Event("input", { bubbles: true }));
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={focus}
          inputMode="numeric"
          autoComplete="one-time-code"
          // Room for a code pasted with its spaces, which the server drops, before the scripts.
          maxLength={20}
          required
          aria-invalid={shown ? true : undefined}
          aria-describedby={`${lead} ${id}-${shown ? "error" : "hint"}`}
          className={
            scripts
              ? "peer absolute inset-0 z-raised size-full cursor-text opacity-0"
              : "h-16 w-full rounded-control border-2 border-border-strong bg-surface-raised px-4 plate-text text-[2rem] tracking-[0.3em] aria-invalid:border-danger aria-invalid:bg-danger-soft"
          }
        />
        {scripts && (
          <div
            aria-hidden="true"
            className="grid grid-cols-6 gap-1.5 rounded-control peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus sm:gap-2"
          >
            {Array.from({ length: 6 }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "grid h-16 place-items-center rounded-control border-2 plate-text text-[2rem] leading-none transition-[background-color,border-color] duration-(--duration-fast) ease-standard",
                  // Back to normal as soon as the person types again.
                  problem || (error && !digits)
                    ? "border-danger bg-danger-soft"
                    : i < digits.length
                      ? "border-border-strong bg-surface-raised"
                      : "border-border-field bg-surface-raised",
                  focused &&
                    i === Math.min(digits.length, 5) &&
                    "border-border-strong bg-surface-raised shadow-[inset_0_-6px_0_var(--color-accent)]",
                )}
              >
                {digits[i] ?? ""}
              </span>
            ))}
          </div>
        )}
      </div>
      {shown ? (
        <FieldError id={`${id}-error`} className="mt-1.5">
          {shown}
        </FieldError>
      ) : (
        <p id={`${id}-hint`} className="mt-1.5 text-app-label text-ink-muted">
          {hint}
          {hint && " "}
          <span className={scripts ? undefined : "invisible"}>{sends}</span>
        </p>
      )}
    </div>
  );
}

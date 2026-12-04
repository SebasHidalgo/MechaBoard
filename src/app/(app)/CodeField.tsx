"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

// True once the page's scripts run; false on the server and while hydrating.
const noop = () => () => {};
const useScripts = () =>
  useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

const clean = (v: string) => v.replace(/\D/g, "").slice(0, 6);

// One real uncontrolled input; once the scripts run it sits invisible over six plate-style boxes.
export function CodeField({
  lead,
  hint,
  digits,
  error,
  onAdopt,
  onDigits,
}: {
  // The id of the words that say where the code came from.
  lead: string;
  hint: string;
  digits: string;
  error?: string;
  onAdopt: (digits: string) => void;
  onDigits: (digits: string, input: HTMLInputElement) => void;
}) {
  const scripts = useScripts();
  const [focused, setFocused] = useState(false);
  // Digits typed before the scripts ran reach the boxes; sending them stays the person's tap.
  const adopt = useCallback(
    (input: HTMLInputElement | null) => {
      if (input?.value) onAdopt(clean(input.value));
    },
    [onAdopt],
  );
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="code">Código</Label>
      <div className="relative">
        <input
          ref={adopt}
          id="code"
          name="code"
          onChange={(e) => {
            const value = clean(e.target.value);
            e.currentTarget.value = value;
            onDigits(value, e.currentTarget);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // The code step opens on this field.
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={`${lead} ${error ? "code-error" : "code-hint"}`}
          className={
            scripts
              ? "peer absolute inset-0 z-raised size-full cursor-text opacity-0"
              : "h-16 w-full rounded-control border-3 border-border-strong bg-surface-raised px-4 display-plate numeric text-[2.25rem] tracking-[0.3em]"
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
                  "grid h-16 place-items-center rounded-control border-3 bg-surface-raised display-plate numeric text-[2.25rem] leading-none transition-colors duration-(--duration-fast) ease-standard",
                  // Back to normal as soon as the person types again.
                  error && !digits ? "border-danger" : "border-border-strong",
                  focused &&
                    i === Math.min(digits.length, 5) &&
                    "bg-accent text-accent-ink",
                )}
              >
                {digits[i] ?? ""}
              </span>
            ))}
          </div>
        )}
      </div>
      {error ? (
        <p id="code-error" className="text-app-label font-semibold text-danger">
          {error}
        </p>
      ) : (
        <p id="code-hint" className="text-app-label text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

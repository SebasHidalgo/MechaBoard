"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

// A wait longer than this says when it ends; a shorter one counts down.
const LONG = 5 * 60;

// The wait's end is a moment of this device's clock, set once: a phone that slept or a page kept hidden counts right when it comes back.
function useSecondsLeft(wait: number) {
  const [left, setLeft] = useState(wait);
  const end = useRef<number | null>(null);
  useEffect(() => {
    if (wait <= 0) return;
    end.current ??= Date.now() + wait * 1000;
    const until = end.current;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(now);
      if (now > 0) timer = setTimeout(tick, now > LONG ? 30_000 : 1000);
    };
    tick();
    return () => clearTimeout(timer);
  }, [wait]);
  return left;
}

/** A form's button that waits before it may be pressed: a countdown, then on by itself; a new wait takes a new `key`. */
export function WaitButton({
  wait,
  when,
  icon,
  label,
  busy = label,
  ...button
}: Omit<
  React.ComponentProps<typeof Button>,
  "asChild" | "children" | "disabled" | "type"
> & {
  // Seconds left as the server counted them.
  wait: number;
  // The wait's end in words: kept by a page without scripts, and shown while the wait is long.
  when?: string;
  icon?: React.ReactNode;
  label: string;
  busy?: string;
}) {
  const live = useHydrated();
  const { pending } = useFormStatus();
  const left = useSecondsLeft(wait);
  // As tall as the button that takes its place (size "lg"): nothing moves when it does.
  if (when && left > 0 && (!live || left > LONG))
    return (
      <p className="flex min-h-14 items-center numeric text-app-label text-ink-muted">
        {when}
      </p>
    );
  return (
    <Button
      type="submit"
      disabled={pending || left > 0}
      aria-busy={pending || undefined}
      {...button}
    >
      {icon}
      {left > 0 ? (
        <span>
          {label}{" "}
          <span className="numeric">
            ({Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")})
          </span>
        </span>
      ) : pending ? (
        busy
      ) : (
        label
      )}
    </Button>
  );
}

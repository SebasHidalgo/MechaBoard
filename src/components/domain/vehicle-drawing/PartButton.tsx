import { kindsLabel, type Mark, zoneLabel } from "@/lib/damage";
import type { Pick } from "./picking";

/** A part's own button, unseen where its mark goes: what the keyboard and a screen reader have of the drawing. */
export function PartButton({
  zone,
  marks,
  pick,
  style,
  onFocused,
}: {
  zone: string;
  marks: readonly Mark[];
  pick: Pick;
  style: React.CSSProperties;
  onFocused: (zone: string | null) => void;
}) {
  const mark = marks.find((m) => m.zone === zone);
  return (
    <button
      type="button"
      data-part={zone}
      style={style}
      // Off, not disabled: the keyboard still reaches each part and hears why.
      aria-disabled={pick.held || undefined}
      aria-describedby={pick.held ? pick.describedBy : undefined}
      // A tap leaves no ring: only the keyboard's focus is drawn.
      onFocus={(e) =>
        e.currentTarget.matches(":focus-visible") && onFocused(zone)
      }
      onBlur={() => onFocused(null)}
      onClick={() => pick.onZone(zone)}
      className="pointer-events-none sr-only scroll-my-32"
    >
      {zoneLabel(zone)}
      {mark && `: ${kindsLabel(mark.kinds).toLowerCase()}`}
    </button>
  );
}

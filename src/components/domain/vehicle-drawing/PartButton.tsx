import { kindsLabel, type Mark, zoneLabel } from "@/lib/damage";
import { tapped } from "@/lib/last-input";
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
      aria-haspopup="dialog"
      aria-expanded={pick.active === zone}
      // A tap leaves no ring, nor the focus an editor gives back after one: only the keyboard's is drawn.
      onFocus={(e) =>
        !tapped() &&
        e.currentTarget.matches(":focus-visible") &&
        onFocused(zone)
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

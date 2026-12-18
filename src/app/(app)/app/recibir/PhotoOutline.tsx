import type { GuidedSlot } from "@/lib/photos";
import { cn } from "@/lib/utils";

// A guided slot's stand-in until its photo is sent (the prototype's PhotoTile): the vehicle from that angle on hatched paper.

const body = "fill-surface-raised stroke-border-strong";
const glass = "fill-surface-sunken";
const tyre = "fill-surface-inverse";

function Car({ slot }: { slot: GuidedSlot }) {
  if (slot === "dashboard")
    return (
      <g className={body} strokeWidth="2.5">
        <circle cx="58" cy="62" r="24" />
        <circle cx="104" cy="62" r="24" />
        <path d="M58 62 L72 50 M104 62 L92 74" strokeLinecap="round" />
        <rect x="88" y="70" width="32" height="10" rx="2" className={glass} />
      </g>
    );
  if (slot === "left" || slot === "right")
    return (
      <g
        className={body}
        strokeWidth="2.5"
        strokeLinejoin="round"
        transform={slot === "right" ? "matrix(-1 0 0 1 160 0)" : undefined}
      >
        <path d="M22 84 V68 Q22 62 30 60 L52 56 L66 42 Q70 38 78 38 H104 Q112 38 116 44 L126 56 Q138 58 138 66 V84 Z" />
        <path d="M70 44 H100 Q106 44 108 48 L114 56 H62 Z" className={glass} />
        <circle cx="46" cy="86" r="11" className={tyre} />
        <circle cx="116" cy="86" r="11" className={tyre} />
      </g>
    );
  return (
    <g className={body} strokeWidth="2.5" strokeLinejoin="round">
      <path d="M38 88 V62 Q38 56 44 54 L54 34 Q56 30 62 30 H98 Q104 30 106 34 L116 54 Q122 56 122 62 V88 Z" />
      <path d="M58 36 H102 L110 54 H50 Z" className={glass} />
      {/* The plate below the lights: headlamps in front, tail lamps behind. */}
      <rect
        x="46"
        y="62"
        width="16"
        height="8"
        rx={slot === "front" ? 3 : 1}
        className={slot === "front" ? glass : tyre}
      />
      <rect
        x="98"
        y="62"
        width="16"
        height="8"
        rx={slot === "front" ? 3 : 1}
        className={slot === "front" ? glass : tyre}
      />
      <rect x="68" y="72" width="24" height="9" rx="1.5" className={glass} />
      <rect x="34" y="86" width="16" height="14" rx="3" className={tyre} />
      <rect x="110" y="86" width="16" height="14" rx="3" className={tyre} />
    </g>
  );
}

function Motorcycle({ slot }: { slot: GuidedSlot }) {
  if (slot === "dashboard")
    return (
      <g className={body} strokeWidth="2.5">
        <circle cx="80" cy="60" r="28" />
        <path d="M80 60 L96 46" strokeLinecap="round" />
        <rect x="66" y="70" width="28" height="9" rx="2" className={glass} />
      </g>
    );
  if (slot === "left" || slot === "right")
    return (
      <g
        className={body}
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        transform={slot === "right" ? "matrix(-1 0 0 1 160 0)" : undefined}
      >
        <circle cx="42" cy="82" r="16" className={tyre} />
        <circle cx="118" cy="82" r="16" className={tyre} />
        <path d="M42 82 L62 58 H96 L118 82" fill="none" />
        <path d="M58 58 Q60 46 76 46 H92 Q100 46 100 54 V58 Z" />
        <path d="M100 54 L108 36 M104 36 H116" fill="none" />
      </g>
    );
  return (
    <g
      className={body}
      strokeWidth="2.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M50 40 H110" fill="none" />
      <path d="M68 40 V56 H92 V40" />
      <circle
        cx="80"
        cy="48"
        r="7"
        className={slot === "front" ? glass : tyre}
      />
      <rect x="72" y="58" width="16" height="42" rx="8" className={tyre} />
    </g>
  );
}

export function PhotoOutline({
  slot,
  moto,
  className,
}: {
  slot: GuidedSlot;
  moto: boolean;
  className?: string;
}) {
  const hatch = `foto-trama-${slot}`;
  return (
    <svg
      viewBox="0 0 160 120"
      className={cn("size-full", className)}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <pattern
          id={hatch}
          width="8"
          height="8"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="8"
            className="stroke-border-subtle"
            strokeWidth="3"
          />
        </pattern>
      </defs>
      <rect width="160" height="120" fill={`url(#${hatch})`} />
      <rect y="98" width="160" height="22" className="fill-border-subtle" />
      {moto ? <Motorcycle slot={slot} /> : <Car slot={slot} />}
    </svg>
  );
}

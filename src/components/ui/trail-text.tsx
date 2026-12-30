import Link from "next/link";
import type { Line } from "@/lib/line";
import { cn } from "@/lib/utils";

// The underline says it is a link, never the colour alone.
const LINK =
  "font-semibold underline decoration-[1.5px] underline-offset-4 hover:decoration-[3px]";

// The row a history's link points at, marked by `:target` (also without scripts).
export const TARGET_ROW =
  "target:bg-surface-sunken target:shadow-[inset_0.375rem_0_0_var(--color-accent)]";

/** A history line; a link to a row (#…) loads its page whole, so `:target` marks the row without scripts. */
export function TrailText({ line }: { line: Line }) {
  return (
    <>
      {line.map((p, i) => {
        if (typeof p === "string") return p;
        const plate = p.plate && "plate-text";
        if (!p.href)
          return (
            <span key={i} className={cn(plate)}>
              {p.text}
            </span>
          );
        return p.href.includes("#") ? (
          <a key={i} href={p.href} className={cn(LINK, plate)}>
            {p.text}
          </a>
        ) : (
          <Link key={i} href={p.href} className={cn(LINK, plate)}>
            {p.text}
          </Link>
        );
      })}
    </>
  );
}
